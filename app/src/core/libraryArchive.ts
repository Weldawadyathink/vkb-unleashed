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
  try {
    return unzipSync(data, { filter: ({ name, size, originalSize, compression }) => {
      const valid = name === MANIFEST ? size > 0 && size <= MAX_MANIFEST : name === SUM ? size === 64 :
        schema.accepts(name, size);
      if (!valid || seen.size >= LIMIT + 2 || seen.has(name) || compression !== 0 || size !== originalSize)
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
  current: T[], incoming: T[], group: (item: T) => string, attributes: (item: T) => unknown[],
) {
  const used = new Set<string>();
  const next = new Map<string, number>();
  const existing = new Map<string, T[]>();
  const contentKey = (item: T) => JSON.stringify([group(item), ...attributes(item), item.file.length, crc32Stm32(item.file)]);
  const numbered = (name: string, n: number) => {
    const suffix = ' (' + n + ')';
    return name.slice(0, 120 - suffix.length).replace(/[\ud800-\udbff]$/, '').trimEnd() + suffix;
  };
  const key = (item: T, name: string) => group(item) + '/' + name.toLowerCase();
  const add = (item: T) => {
    used.add(key(item, item.name));
    const k = contentKey(item);
    const bucket = existing.get(k);
    if (bucket) bucket.push(item);
    else existing.set(k, [item]);
  };
  current.forEach(add);
  const items: T[] = [];
  let renamed = 0;
  for (const item of incoming) {
    let name = item.name;
    const k = key(item, name);
    if (used.has(k)) {
      // A fast bucket narrows possible duplicates. Always compare every byte
      // before skipping, including a previously numbered copy of this item.
      if (existing.get(contentKey(item))?.some(other => {
        const number = / \((\d+)\)$/.exec(other.name);
        const match = key(other, other.name) === k || (number && key(item, numbered(name, +number[1])) === key(other, other.name));
        return match && other.file.every((v, i) => v === item.file[i]);
      })) continue;
      let n = next.get(k) ?? 2;
      do { name = numbered(item.name, n++); } while (used.has(key(item, name)));
      next.set(k, n);
    }
    if (name !== item.name) renamed++;
    const copy = { ...item, name };
    add(copy);
    items.push(copy);
  }
  return { items, renamed, skipped: incoming.length - items.length };
}
