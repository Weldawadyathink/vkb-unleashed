import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { cfgEncrypt, loadBlockFile } from './block';
import { legacyMacroProfile, sameBank, validateBank } from './macros';
import { hex } from './bytes';
import { validateRules, type GameRule } from './games';

export interface Profile {
  id: string;
  name: string;
  description: string;
  created: number;
  updated: number;
  kind: 'profile' | 'backup';
  device: string;
  /** A local digest used to keep backups for different units separate. Never the USB token. */
  unit?: string;
  productId?: number;
  /** Saved from an unchanged, verified device read. Content edits clear this flag. */
  verified?: boolean;
  file: Uint8Array;
}

export interface MacroFile {
  legacy?: boolean;
  id: string;
  name: string;
  device: string;
  unit?: string;
  updated: number;
  backup: boolean;
  file: Uint8Array;
}

interface Library extends DBSchema {
  macros: { key: string; value: MacroFile; indexes: { updated: number } };
  rules: { key: string; value: GameRule[] };
  profiles: {
    key: string;
    value: Profile;
    indexes: { updated: number };
  };
}

let connection: Promise<IDBPDatabase<Library>> | undefined;
function db() {
  if (!connection) {
    connection = openDB<Library>('vkb-unleashed', 3, {
      upgrade(database, oldVersion) {
        if (oldVersion < 1) {
          const profiles = database.createObjectStore('profiles', { keyPath: 'id' });
          profiles.createIndex('updated', 'updated');
        }
        if (oldVersion < 2) database.createObjectStore('rules');
        if (oldVersion < 3) database.createObjectStore('macros', { keyPath: 'id' }).createIndex('updated', 'updated');
      },
      blocking() {
        connection?.then(d => d.close());
        connection = undefined;
      },
      terminated() { connection = undefined; },
    }).catch(e => {
      connection = undefined;
      throw e;
    });
  }
  return connection;
}

function cleanName(name: string) {
  if (!name.trim() || name.length > 120) throw new Error('Enter a profile name of 1 to 120 characters.');
  return name.trim();
}

export async function listProfiles() {
  return (await (await db()).getAllFromIndex('profiles', 'updated')).reverse();
}

export async function getProfile(id: string) {
  const profile = await (await db()).get('profiles', id);
  if (!profile) throw new Error('The profile no longer exists in this library.');
  return profile;
}

export const deleteProfile = async (id: string) => (await db()).delete('profiles', id);

/** The portable backup uses these keys for grouping only. Never serialize them. */
export const localRuleKeys = async () => (await db()).getAllKeys('rules');
export const loadRules = async (unit: string) => validateRules((await (await db()).get('rules', unit)) ?? []);
/** Check the saved assignment and, for automatic uploads, its exact source
 * in one snapshot. A separate window can revoke either during a game check. */
export async function verifyRules(unit: string, rules: GameRule[], profile?: Profile) {
  const tx = (await db()).transaction(['rules', 'profiles']);
  const [saved, current] = await Promise.all([
    tx.objectStore('rules').get(unit),
    profile && tx.objectStore('profiles').get(profile.id),
    tx.done,
  ]);
  if (JSON.stringify(saved ?? []) !== JSON.stringify(rules))
    throw new Error('Game rules changed in another workspace. Reopen this controller to load the current rules.');
  if (profile && (!current || current.kind !== profile.kind || current.updated !== profile.updated ||
      current.unit !== profile.unit || current.verified !== profile.verified || current.productId !== profile.productId ||
      current.file.length !== profile.file.length || !profile.file.every((byte, i) => byte === current.file[i])))
    throw new Error('The saved game profile changed. Review the assignment before switching.');
}

export async function storeRules(unit: string, rules: GameRule[], previous?: GameRule[]) {
  const checked = validateRules(rules);
  const tx = (await db()).transaction('rules', 'readwrite');
  // Several windows or demo workspaces can share a unit. Avoid replacing a
  // newer rule set with a stale editor snapshot, including during import.
  if (previous && JSON.stringify((await tx.store.get(unit)) ?? []) !== JSON.stringify(previous)) {
    await tx.done;
    throw new Error('Game rules changed in another workspace. Close and reopen this controller to see the latest rules.');
  }
  await Promise.all([tx.store.put(checked, unit), tx.done]);
}

export type ProfileSource = {
  name: string; productId?: number; unit?: string; original?: Uint8Array; checked?: { ok: boolean };
};
export const KEEP_BACKUPS = 20;

/** A backup commits in the same transaction as removal of older backups for this unit. */
export async function saveProfile(source: ProfileSource, block: Uint8Array, name: string, description = '', kind: Profile['kind'] = 'profile') {
  const now = Date.now();
  const entry: Profile = {
    id: hex(crypto.getRandomValues(new Uint8Array(16)), ''),
    created: now, updated: now, name: cleanName(name), description: description.trim().slice(0, 2000),
    kind, device: source.name, productId: source.productId, unit: source.unit, file: cfgEncrypt(block),
    verified: kind === 'profile' && !!source.unit && !!source.checked?.ok && source.original?.length === block.length &&
      block.every((v, i) => v === source.original![i]),
  };
  const database = await db();
  const tx = database.transaction('profiles', 'readwrite', { durability: 'strict' });
  if (kind === 'backup' && source.unit) {
    let count = 0;
    let cursor = await tx.store.index('updated').openCursor(null, 'prev');
    while (cursor) {
      const p = cursor.value;
      if (p.kind === 'backup' && p.unit === source.unit && ++count >= KEEP_BACKUPS) await cursor.delete();
      cursor = await cursor.continue();
    }
  }
  await tx.store.add(entry);
  await tx.done;
  return entry;
}

export async function updateProfile(id: string, name: string, description: string, block?: Uint8Array) {
  const title = cleanName(name);
  const file = block && cfgEncrypt(block);
  const tx = (await db()).transaction('profiles', 'readwrite');
  const old = await tx.store.get(id);
  if (!old || old.kind !== 'profile') throw new Error('Select an existing, editable profile.');
  const profile = { ...old, updated: Math.max(Date.now(), old.updated + 1), name: title, description: description.trim().slice(0, 2000),
    file: file ?? old.file, verified: file ? false : old.verified };
  await tx.store.put(profile);
  await tx.done;
  return profile;
}

/** Never rely on a browser download prompt for the only pre-write backup. */
export async function saveBackup(source: ProfileSource, block: Uint8Array, reason: string) {
  try {
    const entry = await saveProfile(source, block, reason + ' · ' + new Date().toLocaleString(), '', 'backup');
    const stored = loadBlockFile((await getProfile(entry.id)).file);
    if (!stored.every((v, i) => v === block[i])) throw new Error('Backup verification failed.');
    return entry;
  } catch (error) {
    throw new Error('Could not save and verify the local backup. Check available storage and site permissions. ' +
      (error instanceof Error ? error.message : String(error)));
  }
}

export async function listBanks() {
  return (await (await db()).getAllFromIndex('macros', 'updated')).reverse();
}

export const deleteBank = async (id: string) => (await db()).delete('macros', id);

export async function saveBank(source: ProfileSource, file: Uint8Array, name: string, backup = false, legacy?: boolean) {
  const entry: MacroFile = {
    id: hex(crypto.getRandomValues(new Uint8Array(16)), ''), name: cleanName(name), device: source.name,
    unit: source.unit, backup, updated: Date.now(), file: validateBank(file, legacy).slice(),
    ...(legacy !== undefined && { legacy }),
  };
  const database = await db();
  const tx = database.transaction('macros', 'readwrite', { durability: 'strict' });
  if (backup && source.unit) {
    let count = 0;
    let cursor = await tx.store.index('updated').openCursor(null, 'prev');
    while (cursor) {
      const previous = cursor.value;
      if (previous.backup && previous.unit === source.unit && ++count >= KEEP_BACKUPS) await cursor.delete();
      cursor = await cursor.continue();
    }
  }
  await tx.store.add(entry);
  await tx.done;
  const saved = await database.get('macros', entry.id);
  if (!saved || saved.legacy !== entry.legacy || !sameBank(saved.file, entry.file)) throw new Error('The local macro backup could not be verified.');
  return saved;
}

/** Archive imports are ordinary local copies. They never inherit verified-device or game-rule privileges. */
export async function importRecovery(backup: import('./backup').ControllerBackup) {
  const { name: device, productId, profiles, macros } = backup;
  const title = (backup.simulated ? 'Demo · ' : '') + device.slice(0, 72);
  const time = Date.now();
  const id = () => hex(crypto.getRandomValues(new Uint8Array(16)), '');
  const imported: Profile[] = [...profiles].map(([slot, block]) => ({
    id: id(), created: time, updated: time, kind: 'profile', verified: false, device, productId,
    name: cleanName(title + ' · Slot ' + slot), file: cfgEncrypt(block),
    description: 'Imported from a controller backup made ' + new Date(backup.created).toLocaleString(),
  }));
  const legacy = legacyMacroProfile(profiles.get(0)!);
  const bank: MacroFile | undefined = macros && {
    id: id(), name: cleanName(title + ' · Macros'), device, legacy, backup: false, updated: time, file: validateBank(macros, legacy).slice(),
  };
  const tx = (await db()).transaction(['profiles', 'macros'], 'readwrite', { durability: 'strict' });
  const jobs = imported.map(p => tx.objectStore('profiles').add(p));
  if (bank) jobs.push(tx.objectStore('macros').add(bank));
  await Promise.all([...jobs, tx.done]);
}

/** All new IDs and records commit together, including on a quota error. A
 * concurrent import in another tab is visible before the duplicate check. */
export async function importLibrary(items: import('./libraryTransfer').LibraryItem[]) {
  const { checkLibraryItem, portableItems, mergePlan } = await import('./libraryTransfer');
  if (!items.length || items.length > 4096) throw new Error('Choose up to 4,096 items to import.');
  items.forEach(checkLibraryItem);
  const tx = (await db()).transaction(['profiles', 'macros'], 'readwrite', { durability: 'strict' });
  try {
    const profiles = tx.objectStore('profiles'), banks = tx.objectStore('macros');
    const [local, macros] = await Promise.all([profiles.getAll(), banks.getAll()]);
    const plan = mergePlan(portableItems(local, macros), items);
    const jobs = plan.items.map(item => {
      const id = hex(crypto.getRandomValues(new Uint8Array(16)), '');
      const { name, device, updated, file, backup, created, description, productId } = item;
      // A ZIP cannot grant automatic writes or bind an entry to a physical controller.
      return item.type === 'profile'
        ? profiles.add({ id, name, device, updated, file, created, description, productId, verified: false, kind: backup ? 'backup' : 'profile' })
        : banks.add({ id, name, device, updated, file, backup, legacy: item.legacy });
    });
    await Promise.all([...jobs, tx.done]);
    return { added: plan.items.length, renamed: plan.renamed, skipped: plan.skipped };
  } catch (err) {
    try { tx.abort(); } catch { /* already aborted */ }
    await tx.done.catch(() => {});
    throw err;
  }
}
