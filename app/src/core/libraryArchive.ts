import { unzipSync, zipSync } from 'fflate';
import { crc32Stm32, hex } from './bytes';

const MANIFEST = 'library.json', SUM = 'library.sha256';
const LIMIT = 4096, MAX_BYTES = 24 * 1024 * 1024, MAX_MANIFEST = 6 * 1024 * 1024;
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { fatal: true });
const hash = async (data: Uint8Array) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data.slice())), '');

export const stamp = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < 8640000000000000;
export const safe = (text: string, max: number) => typeof text === 'string' && text.length <= max &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(text);

/** Keep the number of simultaneous digest requests bounded, even at the item limit. */
async function batches<T, V>(rows: T[], run: (row: T, i: number) => Promise<V>) {
  const result: V[] = [];
  for (let i = 0; i < rows.length; i += 32) {
    const group = rows.slice(i, i + 32).map((row, j) => run(row, i + j));
    result.push(...await Promise.all(group));
  }
  return result;
}

export type ArchiveFormat<F> = {
  format: string;
  fields: (item: F) => F;
  path: (fields: F, index: number) => string;
  accepts: (path: string, size: number) => boolean;
  validate: (item: F & { file: Uint8Array }) => void;
  invalid: string;
};

export async function createArchive<F>(schema: ArchiveFormat<F>, items: (F & { file: Uint8Array })[]) {
  if (!items.length || items.length > LIMIT) throw new Error('Select between 1 and 4,096 library items.');
  let bytes = 0;
  for (const { file } of items) {
    if (!(file instanceof Uint8Array)) throw new Error('Missing library item.');
    bytes += file.length;
    if (bytes > MAX_BYTES) throw new Error('Library ZIP exceeds 24 MiB. Select fewer items.');
  }
  const files: Record<string, Uint8Array> = {};
  const rows = await batches(items, async (item, i) => {
    const fields = schema.fields(item);
    schema.validate(item);
    const path = schema.path(fields, i);
    files[path] = item.file.slice();
    return { ...fields, path, sha256: await hash(files[path]) };
  });
  const manifest = encoder.encode(JSON.stringify({ format: schema.format, created: Date.now(), items: rows }));
  if (manifest.length > MAX_MANIFEST) throw new Error('Too much profile metadata. Export a smaller selection.');
  const result = zipSync({ [MANIFEST]: manifest, [SUM]: encoder.encode(await hash(manifest)), ...files }, { level: 0 });
  if (result.length > MAX_BYTES) throw new Error('Library ZIP exceeds 24 MiB. Select fewer items.');
  return result;
}

function unpack<F>(schema: ArchiveFormat<F>, data: Uint8Array) {
  const seen = new Set<string>();
  let bytes = 0;
  try {
    return unzipSync(data, { filter: ({ name, size, originalSize, compression }) => {
      const valid = name === MANIFEST ? size > 0 && size <= MAX_MANIFEST : name === SUM ? size === 64 :
        schema.accepts(name, size);
      // Bound the sum as well as the file on disk. Multiple directory
      // records may point at overlapping regions of the input.
      bytes += size;
      if (!valid || bytes > data.length || seen.size >= LIMIT + 2 || seen.has(name) || compression !== 0 || size !== originalSize)
        throw new Error('Invalid library member.');
      seen.add(name);
      return true;
    } });
  } catch { throw new Error(schema.invalid); }
}

export async function readArchive<F>(schema: ArchiveFormat<F>, file: Blob) {
  if (file.size < 100 || file.size > MAX_BYTES) throw new Error('Choose a library ZIP up to 24 MiB.');
  const files = unpack(schema, new Uint8Array(await file.arrayBuffer()));
  if (!files[MANIFEST] || !files[SUM] || decoder.decode(files[SUM]) !== await hash(files[MANIFEST]))
    throw new Error('The library manifest is missing or damaged.');
  let manifest;
  try { manifest = JSON.parse(decoder.decode(files[MANIFEST])); }
  catch { throw new Error('Invalid library manifest.'); }
  if (manifest?.format !== schema.format || !stamp(manifest.created) || !Array.isArray(manifest.items) ||
      !manifest.items.length || manifest.items.length > LIMIT || manifest.items.length !== Object.keys(files).length - 2)
    throw new Error('Unknown library format or missing files.');
  const rows: (F & { path: string; sha256: string })[] = manifest.items;
  const items = await batches(rows, async (row, i) => {
    const fields = schema.fields(row);
    const path = schema.path(fields, i);
    const data = files[path];
    if (row.path !== path || !data || row.sha256 !== await hash(data))
      throw new Error('Missing file or checksum mismatch for ' + path + '.');
    const item = { ...fields, file: data };
    schema.validate(item);
    return item;
  });
  return { created: manifest.created as number, items };
}

export function mergeCopies<T extends { file: Uint8Array; name: string }>(
  current: T[], incoming: T[], group: (item: T) => string, attributes: (item: T) => unknown[], maxName = 120,
) {
  // Look up the name first. Looking at every existing file, even to hash it,
  // makes adding a single new profile depend on the size of the library.
  type Bucket = { copies: T[]; byContent?: Map<string, T[]> };
  const used = new Map<string, Bucket>();
  const aliases = new Map<number, Map<string, Bucket>>();
  const next = new Map<string, number>();
  const stem = (name: string, width: number) =>
    name.slice(0, maxName - width).replace(/[\ud800-\udbff]$/, '').trimEnd();
  const key = (item: T, name: string) => group(item) + '/' + name.toLowerCase();
  const computed = new WeakMap<Uint8Array, number>();
  const fingerprint = (file: Uint8Array) => {
    const known = computed.get(file);
    if (known !== undefined) return known;
    const value = crc32Stm32(file);
    computed.set(file, value);
    return value;
  };
  const contentKey = (item: T) => JSON.stringify([fingerprint(item.file), item.file.length, ...attributes(item)]);
  const index = (map: Map<string, T[]>, item: T) => {
    const content = contentKey(item);
    const list = map.get(content);
    if (list) list.push(item);
    else map.set(content, [item]);
  };
  const append = (map: Map<string, Bucket>, k: string, item: T) => {
    const bucket = map.get(k);
    if (!bucket) { map.set(k, { copies: [item] }); return; }
    bucket.copies.push(item);
    if (bucket.byContent) index(bucket.byContent, item);
  };
  const add = (item: T) => {
    append(used, key(item, item.name), item);
    const suffix = / \(([1-9]\d*)\)$/.exec(item.name);
    if (!suffix) return;
    // A long profile name loses a different number of characters at (10),
    // (100), etc. Index the exact stem saved for each suffix width.
    const width = suffix[0].length;
    let names = aliases.get(width);
    if (!names) aliases.set(width, names = new Map());
    append(names, key(item, item.name.slice(0, -width)), item);
  };
  const contains = (bucket: Bucket, item: T) => {
    if (!bucket.byContent && bucket.copies.length >= 8) {
      bucket.byContent = new Map();
      for (const previous of bucket.copies) index(bucket.byContent, previous);
    }
    const candidates = bucket.byContent ? bucket.byContent.get(contentKey(item)) : bucket.copies;
    if (!candidates) return false;
    // A checksum only narrows the search. Require identical metadata and bytes.
    const details = attributes(item);
    return candidates.some(other => {
      if (other.file.length !== item.file.length || attributes(other).some((v, i) => v !== details[i])) return false;
      for (let i = 0; i < other.file.length; i++) if (other.file[i] !== item.file[i]) return false;
      return true;
    });
  };
  current.forEach(add);
  const items: T[] = [];
  let renamed = 0;
  nextItem: for (const item of incoming) {
    let name = item.name;
    const k = key(item, name);
    const direct = used.get(k);
    if (direct) {
      if (contains(direct, item)) continue;
      for (const [width, names] of aliases) {
        const alternate = names.get(key(item, stem(item.name, width)));
        if (alternate && contains(alternate, item)) continue nextItem;
      }
      let n = next.get(k) ?? 2;
      do {
        const suffix = ' (' + n++ + ')';
        name = stem(item.name, suffix.length) + suffix;
      } while (used.has(key(item, name)));
      next.set(k, n);
      renamed++;
    }
    const copy = { ...item, name };
    add(copy);
    items.push(copy);
  }
  return { items, renamed, skipped: incoming.length - items.length };
}
