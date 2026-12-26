import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { bindingFile, readBindingFile, TITLE_LIMIT, type Sheet } from './bindings';

export interface SheetRef { id: number; revision: number }
export interface SavedSheet extends SheetRef {
  device: string;
  modified: number;
  sheet: Sheet;
}

interface SheetDB extends DBSchema {
  sheets: { key: number; value: Omit<SavedSheet, 'id'> };
}

let connection: Promise<IDBPDatabase<SheetDB>> | undefined;
function db() {
  return connection ??= openDB<SheetDB>('vkb-unleashed-bindings', 1, {
    upgrade(database) { database.createObjectStore('sheets', { autoIncrement: true }); },
    blocking() { connection?.then(conn => conn.close()); connection = undefined; },
    terminated() { connection = undefined; },
  }).catch(err => { connection = undefined; throw err; });
}

export async function sheets() {
  const tx = (await db()).transaction('sheets', 'readonly');
  const [keys, data] = await Promise.all([tx.store.getAllKeys(), tx.store.getAll(), tx.done]);
  return data.map((d, i) => ({ ...d, id: keys[i] })).sort((a, b) => b.modified - a.modified || b.id - a.id);
}

async function change(ref: SheetRef | undefined, data?: Omit<SavedSheet, 'id'>) {
  const tx = (await db()).transaction('sheets', 'readwrite');
  if (ref && (await tx.store.get(ref.id))?.revision !== ref.revision) {
    await tx.done;
    throw new Error('That sheet changed in another window. Save a copy or reopen the current version.');
  }
  if (!data && ref) {
    await Promise.all([tx.store.delete(ref.id), tx.done]);
    return ref.id;
  }
  const [id] = await Promise.all([tx.store.put(data!, ref?.id), tx.done]);
  return id;
}

export async function saveSheet(sheet: Sheet, device: string, ref?: SheetRef): Promise<SavedSheet> {
  // Keep the library and transfer format subject to exactly the same checks.
  const data = { sheet: readBindingFile(bindingFile(sheet)), device, modified: Date.now(), revision: (ref?.revision ?? 0) + 1 };
  return { ...data, id: await change(ref, data) };
}

export const removeSheet = (ref: SheetRef) => change(ref);

export type PortableSheet = Pick<SavedSheet, 'device' | 'modified' | 'sheet'>;

/** Match the content independently of the suffix assigned on a previous
 * import. A sheet from another machine never inherits a revision or key. */
export async function importSheets(incoming: PortableSheet[]) {
  if (!incoming.length || incoming.length > 4096) throw new Error('Choose up to 4,096 binding sheets.');
  const { safe, stamp, mergeCopies } = await import('./libraryArchive');
  const row = ({ device, modified, sheet }: PortableSheet) => {
    if (!safe(device, 512) || !stamp(modified)) throw new Error('Invalid binding sheet details.');
    const checked = readBindingFile(bindingFile(sheet));
    const actions = Object.fromEntries(Object.keys(checked.actions).sort().map(key => [key, checked.actions[key]]));
    const file = bindingFile({ title: 'Sheet', notes: checked.notes, actions });
    return { sheet: checked, device, modified, name: checked.title, file };
  };
  const additions = incoming.map(row);
  const tx = (await db()).transaction('sheets', 'readwrite', { durability: 'strict' });
  try {
    const current = (await tx.store.getAll()).map(row);
    const plan = mergeCopies(current, additions, () => 'sheet', item => [item.device], TITLE_LIMIT);
    const writes = plan.items.map(({ name, sheet, device, modified }) =>
      tx.store.add({ device, modified, revision: 1, sheet: { ...sheet, title: name } }));
    await Promise.all([...writes, tx.done]);
    return { added: writes.length, skipped: plan.skipped, renamed: plan.renamed };
  } catch (err) {
    try { tx.abort(); } catch { /* already aborted */ }
    await tx.done.catch(() => {});
    throw err;
  }
}
