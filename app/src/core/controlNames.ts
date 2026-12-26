import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export type ControlNames = ReadonlyMap<number, string>;
export const NAME_FILE_LIMIT = 64 * 1024;
export const MAX_CONTROL_NAME = 48;

function checked(line: unknown, name: unknown) {
  if (typeof line !== 'number' || !Number.isInteger(line) || line < 1 || line > 128)
    throw new Error('Control names need line numbers from 1 to 128.');
  if (typeof name !== 'string' || !name.trim() || name.length > MAX_CONTROL_NAME ||
    /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(name))
    throw new Error('Use 1 to 48 visible characters on line ' + line + '.');
  return { line, name: name.trim() };
}

const rows = (names: ControlNames) => Array.from(names, ([line, name]) => checked(line, name)).sort((a, b) => a.line - b.line);

export function controlNameFile(names: ControlNames) {
  return new TextEncoder().encode(JSON.stringify({ format: 'vkb-unleashed-control-names', version: 1, names: rows(names) }, null, 2));
}

function fromRows(input: unknown) {
  if (!Array.isArray(input) || input.length > 128) throw new Error('Expected at most 128 control names.');
  const names = new Map<number, string>();
  for (const entry of input) {
    const { line, name } = checked(entry?.line, entry?.name);
    if (names.has(line)) throw new Error('More than one name for line ' + line + '.');
    names.set(line, name);
  }
  return names;
}

export function readControlNameFile(data: Uint8Array) {
  if (!data.length || data.length > NAME_FILE_LIMIT) throw new Error('Choose a control names file up to 64 KiB.');
  let value;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)); }
  catch { throw new Error('Invalid control names file. Choose a JSON export from VKB Unleashed.'); }
  if (value?.format !== 'vkb-unleashed-control-names' || value.version !== 1)
    throw new Error('Unrecognized control names file or version.');
  return fromRows(value.names);
}

export function nameChanges(before: ControlNames, after: ControlNames) {
  return [...new Set([...before.keys(), ...after.keys()])].sort((a, b) => a - b)
    .filter(line => before.get(line) !== after.get(line));
}

interface NameDB extends DBSchema {
  names: { key: string; value: { line: number; name: string }[] };
}

// Kept separate so a portable build with an older profile schema can
// still open the shared library. Keys never appear in exported names.
let connection: Promise<IDBPDatabase<NameDB>> | undefined;
function db() {
  return connection ??= openDB<NameDB>('vkb-unleashed-controls', 1, {
    upgrade(database) { database.createObjectStore('names'); },
    blocking() { connection?.then(conn => conn.close()); connection = undefined; },
    terminated() { connection = undefined; },
  }).catch(err => { connection = undefined; throw err; });
}

export const localControlKeys = async () => (await db()).getAllKeys('names');

export async function loadNames(key: string) {
  return fromRows((await (await db()).get('names', key)) ?? []);
}

export async function saveNames(key: string, before: ControlNames, after: ControlNames) {
  const records = rows(after);
  const tx = (await db()).transaction('names', 'readwrite');
  const current = fromRows((await tx.store.get(key)) ?? []);
  if (nameChanges(before, current).length) {
    await tx.done;
    throw new Error('Names changed in another window. Reload the saved names before editing again.');
  }
  await Promise.all([records.length ? tx.store.put(records, key) : tx.store.delete(key), tx.done]);
  return fromRows(records);
}
