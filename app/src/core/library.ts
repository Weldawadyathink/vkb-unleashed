import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { cfgEncrypt, loadBlockFile } from './block';
import { hex } from './bytes';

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
  file: Uint8Array;
}

interface Library extends DBSchema {
  profiles: {
    key: string;
    value: Profile;
    indexes: { updated: number };
  };
}

let connection: Promise<IDBPDatabase<Library>> | undefined;
function db() {
  if (!connection) {
    connection = openDB<Library>('vkb-unleashed', 1, {
      upgrade(database) {
        const profiles = database.createObjectStore('profiles', { keyPath: 'id' });
        profiles.createIndex('updated', 'updated');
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

export type ProfileSource = { name: string; productId?: number; unit?: string };
export const KEEP_BACKUPS = 20;

/** A backup commits in the same transaction as removal of older backups for this unit. */
export async function saveProfile(source: ProfileSource, block: Uint8Array, name: string, description = '', kind: Profile['kind'] = 'profile') {
  const now = Date.now();
  const entry: Profile = {
    id: hex(crypto.getRandomValues(new Uint8Array(16)), ''),
    created: now, updated: now, name: cleanName(name), description: description.trim().slice(0, 2000),
    kind, device: source.name, productId: source.productId, unit: source.unit, file: cfgEncrypt(block),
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
  const profile = { ...old, updated: Date.now(), name: title, description: description.trim().slice(0, 2000), file: file ?? old.file };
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
