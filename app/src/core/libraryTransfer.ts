import { unzipSync, zipSync } from 'fflate';
import { cfgDecrypt, isProfileSize } from './block';
import { crc32Stm32, hex } from './bytes';
import type { MacroFile, Profile } from './library';
import { BANK_SIZE, validateBank } from './macros';

const VERSION = 'vkb-unleashed/library/1';
const MANIFEST = 'library.json', SUM = 'library.sha256';
const LIMIT = 4096, MAX_BYTES = 24 * 1024 * 1024, MAX_MANIFEST = 6 * 1024 * 1024;
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { fatal: true });
const hash = async (data: Uint8Array) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data.slice())), '');

/** Portable data has no unit ID, verification flags, game rules or storage keys. */
export type LibraryItem = {
  type: 'profile' | 'macro'; backup: boolean; name: string; description: string;
  device: string; productId?: number; created: number; updated: number; file: Uint8Array;
};
export type LibraryBundle = { created: number; items: LibraryItem[] };

export function portableItems(profiles: Profile[], banks: MacroFile[]): LibraryItem[] {
  return [
    ...profiles.map(({ kind, name, description, device, productId, created, updated, file }) =>
      ({ type: 'profile' as const, name, description, device, productId, created, updated, file, backup: kind === 'backup' })),
    ...banks.map(({ name, device, updated, backup, file }) =>
      ({ type: 'macro' as const, name, description: '', device, created: updated, updated, file, backup })),
  ];
}

const stamp = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < 8640000000000000;
const safe = (text: string, max: number) => typeof text === 'string' && text.length <= max &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(text);

function metadata(item: Omit<LibraryItem, 'file'>) {
  if (!item || !['profile', 'macro'].includes(item.type) || typeof item.backup !== 'boolean' ||
      !safe(item.name, 120) || !item.name.trim() || !safe(item.description, 2000) || !safe(item.device, 512) ||
      item.productId !== undefined && (!Number.isInteger(item.productId) || item.productId < 1 || item.productId > 65535) ||
      !stamp(item.created) || !stamp(item.updated) || item.updated < item.created ||
      item.type === 'macro' && (item.description || item.productId !== undefined))
    throw new Error('Invalid profile or macro details in library.');
  const { type, backup, name, description, device, productId, created, updated } = item;
  return { type, backup, name, description, device, productId, created, updated };
}
export function checkLibraryItem(item: LibraryItem) {
  metadata(item);
  if (!(item.file instanceof Uint8Array)) throw new Error('Missing library item.');
  if (item.type === 'macro') validateBank(item.file);
  else cfgDecrypt(item.file);
}

function pathFor(type: LibraryItem['type'], i: number) {
  const n = (i + 1).toString().padStart(4, '0');
  return type === 'profile' ? 'profiles/' + n + '.cfg' : 'macros/' + n + '.mcr';
}

/** Keep the number of simultaneous digest requests bounded, even at the item limit. */
async function batches<T, V>(rows: T[], run: (row: T, i: number) => Promise<V>) {
  const result: V[] = [];
  for (let i = 0; i < rows.length; i += 32) {
    const group = rows.slice(i, i + 32).map((row, j) => run(row, i + j));
    result.push(...await Promise.all(group));
  }
  return result;
}

export async function createLibraryZip(items: LibraryItem[]) {
  if (!items.length || items.length > LIMIT) throw new Error('Select between 1 and 4,096 library items.');
  const files: Record<string, Uint8Array> = {};
  const rows = await batches(items, async (item, i) => {
    const fields = metadata(item);
    checkLibraryItem(item);
    const path = pathFor(item.type, i);
    files[path] = item.file.slice();
    return { ...fields, path, sha256: await hash(files[path]) };
  });
  const manifest = encoder.encode(JSON.stringify({ format: VERSION, created: Date.now(), items: rows }));
  if (manifest.length > MAX_MANIFEST) throw new Error('Too much profile metadata. Export a smaller selection.');
  const result = zipSync({ [MANIFEST]: manifest, [SUM]: encoder.encode(await hash(manifest)), ...files }, { level: 0 });
  if (result.length > MAX_BYTES) throw new Error('Library ZIP exceeds 24 MiB. Select fewer items.');
  return result;
}

function unpack(data: Uint8Array) {
  const seen = new Set<string>();
  try {
    return unzipSync(data, { filter: ({ name, size, originalSize, compression }) => {
      const valid = name === MANIFEST ? size > 0 && size <= MAX_MANIFEST : name === SUM ? size === 64 :
        /^profiles\/\d{4}\.cfg$/.test(name) ? isProfileSize(size) :
        /^macros\/\d{4}\.mcr$/.test(name) && size === BANK_SIZE;
      if (!valid || seen.size >= LIMIT + 2 || seen.has(name) || compression !== 0 || size !== originalSize)
        throw new Error('Invalid library member.');
      seen.add(name);
      return true;
    } });
  } catch { throw new Error('Choose an unmodified VKB Unleashed library ZIP. For one controller, use Open recovery ZIP.'); }
}

export async function readLibraryZip(file: Blob): Promise<LibraryBundle> {
  if (file.size < 100 || file.size > MAX_BYTES) throw new Error('Choose a library ZIP up to 24 MiB.');
  const files = unpack(new Uint8Array(await file.arrayBuffer()));
  if (!files[MANIFEST] || !files[SUM] || decoder.decode(files[SUM]) !== await hash(files[MANIFEST]))
    throw new Error('The library manifest is missing or damaged.');
  let manifest;
  try { manifest = JSON.parse(decoder.decode(files[MANIFEST])); }
  catch { throw new Error('Invalid library manifest.'); }
  if (manifest?.format !== VERSION || !stamp(manifest.created) || !Array.isArray(manifest.items) ||
      !manifest.items.length || manifest.items.length > LIMIT || manifest.items.length !== Object.keys(files).length - 2)
    throw new Error('Unknown library format or missing files.');
  const rows: (LibraryItem & { path: string; sha256: string })[] = manifest.items;
  const items = await batches(rows, async (row, i) => {
    const fields = metadata(row);
    const path = pathFor(fields.type, i);
    const data = files[path];
    if (row.path !== path || !data || row.sha256 !== await hash(data))
      throw new Error('Missing file or checksum mismatch for ' + path + '.');
    const item = { ...fields, file: data };
    checkLibraryItem(item);
    return item;
  });
  return { created: manifest.created, items };
}

export function mergePlan(current: LibraryItem[], incoming: LibraryItem[]) {
  const used = new Set<string>();
  const next = new Map<string, number>();
  const existing = new Map<string, LibraryItem[]>();
  const contentKey = (item: LibraryItem) => JSON.stringify([item.type, item.backup, item.device,
    item.description, item.productId, item.file.length, crc32Stm32(item.file)]);
  const numbered = (name: string, n: number) => {
    const suffix = ' (' + n + ')';
    return name.slice(0, 120 - suffix.length).trimEnd() + suffix;
  };
  const key = (item: LibraryItem, name: string) => item.type + '/' + +item.backup + '/' + name.toLowerCase();
  const add = (item: LibraryItem) => {
    used.add(key(item, item.name));
    const k = contentKey(item);
    const bucket = existing.get(k);
    if (bucket) bucket.push(item);
    else existing.set(k, [item]);
  };
  current.forEach(add);
  const items: LibraryItem[] = [];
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
