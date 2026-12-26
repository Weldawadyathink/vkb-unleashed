import { unzipSync, zipSync } from 'fflate';
import { BLOCK_SIZE, CLASSIC_SIZE, blockCrcOk, cfgEncrypt, isProfileSize, loadBlockFile, writeRefusal } from './block';
import { hex } from './bytes';
import { BANK_SIZE, legacyMacroProfile, validateBank } from './macros';

const META = 'manifest.json', BANK = 'macros.mcr';
const FORMAT = 'vkb-unleashed/controller-backup/1';
const MAX_SIZE = 48 * 1024;

export interface ControllerBackup {
  created: string;
  name: string;
  productId: number;
  simulated: boolean;
  inventory: boolean;
  profiles: Map<number, Uint8Array>;
  macros?: Uint8Array;
}

const safeName = (name: string) => name.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 100).trim() || 'VKB controller';
const digest = async (bytes: Uint8Array) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice())), '');

function checkSlot(slot: number, primary: Uint8Array | undefined, block: Uint8Array) {
  if (!Number.isInteger(slot) || slot < 0 || slot > 7 || !primary) throw new Error('Invalid profile inventory.');
  if (slot && primary.length !== BLOCK_SIZE) throw new Error('Alternate slots require XT2.');
  const reason = writeRefusal(primary, block);
  if (reason) throw new Error(reason);
  if (!blockCrcOk(block)) throw new Error('Invalid checksum on slot ' + slot + '.');
}

export async function createArchive(backup: ControllerBackup) {
  const { created, productId, inventory, simulated, profiles, macros } = backup;
  const data: Record<string, Uint8Array> = {};
  const primary = profiles.get(0);
  if (!primary) throw new Error('The backup has no primary profile.');
  for (const [n, block] of profiles) {
    checkSlot(n, primary, block);
    data['slot-' + n + '.cfg'] = cfgEncrypt(block);
  }
  if (macros) data[BANK] = validateBank(macros, legacyMacroProfile(primary)).slice();
  const files: Record<string, string> = {};
  for (const [path, payload] of Object.entries(data)) files[path] = await digest(payload);
  const manifest = { format: FORMAT, created, name: safeName(backup.name), productId, simulated, inventory, files };
  data[META] = new TextEncoder().encode(JSON.stringify(manifest, null, 2) + '\n');
  return zipSync(data, { level: 0 });
}

function unpack(bytes: Uint8Array) {
  if (bytes.length < CLASSIC_SIZE || bytes.length > MAX_SIZE) throw new Error('Unexpected controller archive size.');
  const seen = new Set<string>();
  try {
    return unzipSync(bytes, { filter: ({ name, compression, size, originalSize }) => {
      // Only accept the bounded, stored records we export. Never write a supplied path to disk.
      if (seen.has(name) || seen.size >= 10 || compression !== 0 || originalSize !== size ||
        !(name === META ? size > 0 && size <= 4096 : name === BANK ? size === BANK_SIZE :
          /^slot-[0-7]\.cfg$/.test(name) && isProfileSize(size)))
        throw new Error('Unexpected ZIP member.');
      seen.add(name);
      return true;
    } });
  } catch { throw new Error('Choose an unmodified VKB Unleashed backup ZIP.'); }
}

export async function readArchive(file: Blob): Promise<ControllerBackup> {
  if (file.size > MAX_SIZE) throw new Error('A controller backup must be 48 KiB or smaller.');
  const data = unpack(new Uint8Array(await file.arrayBuffer()));
  if (!data[META] || !data['slot-0.cfg']) throw new Error('The archive needs a manifest and a primary profile.');
  let manifest;
  try { manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data[META])); }
  catch { throw new Error('Cannot read the backup manifest.'); }
  if (!manifest || manifest.format !== FORMAT || typeof manifest.name !== 'string' ||
      !Number.isInteger(manifest.productId) || manifest.productId < 1 || manifest.productId > 65535 ||
      typeof manifest.simulated !== 'boolean' || typeof manifest.inventory !== 'boolean' ||
      typeof manifest.created !== 'string' || !Number.isFinite(Date.parse(manifest.created)) ||
      !manifest.files || typeof manifest.files !== 'object' || Array.isArray(manifest.files) ||
      Object.keys(manifest.files).length !== Object.keys(data).length - 1)
    throw new Error('Unrecognized controller backup format.');
  const profiles = new Map<number, Uint8Array>();
  for (const [path, block] of Object.entries(data).sort(([a], [b]) => a.localeCompare(b))) {
    if (path === META) continue;
    if (manifest.files[path] !== await digest(block)) throw new Error('Backup checksum mismatch in ' + path + '.');
    if (path === BANK) continue;
    const n = Number(path[5]), b = loadBlockFile(block);
    checkSlot(n, n ? profiles.get(0) : b, b);
    profiles.set(n, b);
  }
  const { created, name, productId, simulated, inventory } = manifest;
  return { created: new Date(created).toISOString(), name: safeName(name), productId, simulated, inventory,
    profiles, macros: data[BANK] ? validateBank(data[BANK], legacyMacroProfile(profiles.get(0)!)) : undefined };
}
