import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { crc32Stm32 } from './bytes';
import { NG_PAIR } from './block';
import { checkPair, type NgPair } from './v20';
import type { NgRead } from './v20Usb';
import { readNgFile, writeNgFile } from './v20File';

// Separate store so opening V20 does not force an upgrade of the ordinary
// library, and older desktop releases can still use their existing database.
export interface NgEntry {
  id: string;
  name: string;
  created: number;
  slot?: number;
  version?: number;
  file: Uint8Array;
  checksum: number;
  mark?: string;
  demo?: boolean;
}
interface Library extends DBSchema {
  records: { key: string; value: NgEntry; indexes: { created: number } };
}

let connection: Promise<IDBPDatabase<Library>> | undefined;
function db() {
  return connection ??= openDB<Library>('vkb-unleashed-v20', 1, {
    upgrade(database) {
      database.createObjectStore('records', { keyPath: 'id' }).createIndex('created', 'created');
    },
    blocking() {
      connection?.then(d => d.close());
      connection = undefined;
    },
    terminated() { connection = undefined; },
  }).catch(error => {
    connection = undefined;
    throw error;
  });
}

export const listNg = async () => (await (await db()).getAllFromIndex('records', 'created')).reverse();
export const removeNg = async (id: string) => (await db()).delete('records', id);
export const ngExtension = (entry: NgEntry) => entry.file.length === NG_PAIR ? '.bin' : '.cfg';

export function openNg(entry: Omit<NgEntry, 'id' | 'mark'>): NgPair {
  const { name, file, checksum, slot } = entry;
  if (!(file instanceof Uint8Array) || crc32Stm32(file) !== checksum || slot !== undefined && file.length !== NG_PAIR)
    throw new Error('Damaged local V20 copy. Use an exported original.');
  const pair = file.length === NG_PAIR ? { data: file.slice() } : readNgFile(file);
  checkPair(pair.data);
  return { name, ...pair, ...(entry.demo && { demo: true }) };
}

function entry(label: string, file: Uint8Array): NgEntry {
  const name = label.trim();
  if (!name || name.length > 120) throw new Error('Enter a V20 profile name of 1 to 120 characters.');
  return { id: crypto.randomUUID(), name, file, created: Date.now(), checksum: crc32Stm32(file) };
}

async function store(entries: NgEntry[]) {
  const database = await db();
  const tx = database.transaction('records', 'readwrite', { durability: 'strict' });
  await Promise.all([...entries.map(item => tx.store.add(item)), tx.done]);
  const committed = await Promise.all(entries.map(item => database.get('records', item.id)));
  for (const [i, item] of entries.entries()) {
    const saved = committed[i];
    if (!saved || saved.slot !== item.slot || saved.version !== item.version || saved.mark !== item.mark ||
        saved.file.length !== item.file.length || !item.file.every((v, n) => v === saved.file[n]))
      throw new Error('Could not verify a saved V20 record.');
    openNg(saved);
  }
}

export async function canRestoreNg(entry: NgEntry, source: NgRead) {
  if (entry.demo || !entry.mark || source.refusal || source.attempted || entry.file.length !== NG_PAIR ||
      entry.slot !== undefined && entry.slot !== source.slot) return false;
  return entry.mark === await source.localMark(openNg(entry).data);
}

export async function saveNg({ name, data, header, demo }: NgPair, source?: NgRead) {
  checkPair(data);
  const copy = entry(name, header ? writeNgFile(data, header) : data.slice());
  if (demo) copy.demo = true;
  else if (source && !header) copy.mark = await source.localMark(copy.file);
  await store([copy]);
  return copy;
}

export async function backupNg(device: string, version: number, copies: { slot: number; data: Uint8Array }[], source?: NgRead) {
  const used = new Set<number>();
  if (!copies.length) throw new Error('No original V20 records to back up.');
  const entries: NgEntry[] = copies.map(({ slot, data }) => {
    if (used.has(slot) || !Number.isInteger(slot) || slot < 0 || slot > 7) throw new Error('Invalid V20 backup slot.');
    used.add(slot);
    const name = device.trim().slice(0, 96) + ' · slot ' + slot;
    return { ...entry(name, checkPair(data).slice()), slot, version };
  });
  if (source) await Promise.all(entries.map(async item => {
    item.mark = await source.localMark(item.file, item.slot);
    if (!item.mark) throw new Error('Could not associate the original V20 records with this device.');
  }));
  await store(entries);
  return entries;
}

export async function importNgLibrary(input: import('./v20Transfer').NgPortable[]) {
  if (!input.length || input.length > 4096) throw new Error('Select 1 to 4,096 V20 copies.');
  const { checkedNgCopy, mergeNgCopies } = await import('./v20Transfer');
  const copies = input.map(checkedNgCopy);
  const tx = (await db()).transaction('records', 'readwrite', { durability: 'strict' });
  try {
    // Check duplicates in this transaction so a second window cannot race us.
    const plan = mergeNgCopies(await tx.store.getAll(), copies);
    const writes = plan.items.map(({ name, file, created, slot, version, demo, checksum }) =>
      tx.store.add({ id: crypto.randomUUID(), name, file, created, checksum, ...(demo && { demo }),
        ...(slot !== undefined && { slot, version }) }));
    await Promise.all([...writes, tx.done]);
    return { added: writes.length, renamed: plan.renamed, skipped: plan.skipped };
  } catch (error) {
    try { tx.abort(); } catch { /* already aborted */ }
    await tx.done.catch(() => {});
    throw error;
  }
}
