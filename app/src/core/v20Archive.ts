import { unzipSync, zipSync } from 'fflate';
import { firmwareWord, NG_PAIR, NG_RECORD } from './block';
import { hex } from './bytes';
import { BANK_SIZE, macroSupport, validateBank } from './macros';
import { checkPair } from './v20';
import type { SavedPair } from './v20Usb';

const FORMAT = 'vkb-unleashed/v20-backup/1';
const WITH_BANK = 'vkb-unleashed/v20-backup/2';
const BANK = 'macros.mcr';
const META = 'manifest.json', SUM = 'manifest.sha256';
const MAX_SIZE = 56 * 1024;
const path = (slot: number) => 'slot-' + slot + '.bin';
const encode = (text: string) => new TextEncoder().encode(text);
const decoder = new TextDecoder('utf-8', { fatal: true });
const digest = async (data: Uint8Array) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data.slice())), '');
const versionOk = (version: number) => Number.isInteger(version) && version >= 0x1988 && version < 0x3000;

export interface NgArchive {
  created: number;
  version: number;
  copies: SavedPair[];
  macros?: Uint8Array;
}

function validate(copies: readonly SavedPair[], version: number, macros?: Uint8Array) {
  if (!versionOk(version) || !copies.length || copies.length > 8) throw new Error('Invalid V20 backup inventory.');
  const global = checkPair(copies[0].data).subarray(0, NG_RECORD);
  let mask = 0;
  for (const { slot, data } of copies) {
    if (!Number.isInteger(slot) || slot < 0 || slot > 7 || mask & (1 << slot))
      throw new Error('Invalid or duplicate slot in V20 backup.');
    mask |= 1 << slot;
    checkPair(data);
    if (!global.every((v, i) => v === data[i])) throw new Error('The controller records in this V20 backup differ.');
  }
  if (macros !== undefined) {
    validateBank(macros, false);
    const data = copies[0].data;
    if (!(mask & 1) || firmwareWord(data) !== version || !macroSupport(data))
      throw new Error('A V20 macro backup needs a matching modern firmware revision and slot 0.');
  }
  return mask;
}

/** Raw pairs are unmodified, including the first four bytes. Keep device
 * identifiers, local restore marks and product strings out of the manifest. */
export async function createNgArchive(copies: readonly SavedPair[], version: number, macros?: Uint8Array) {
  const mask = validate(copies, version, macros);
  const format = macros ? WITH_BANK : FORMAT;
  const files: Record<string, Uint8Array> = {};
  const hashes: Record<string, string> = {};
  for (const { slot, data } of copies) files[path(slot)] = data.slice();
  if (macros) files[BANK] = macros.slice();
  for (const [name, data] of Object.entries(files)) hashes[name] = await digest(data);
  const meta = encode(JSON.stringify({ format, created: Date.now(), version, mask, hashes }, null, 2) + '\n');
  const archive = zipSync({ [META]: meta, [SUM]: encode(await digest(meta)), ...files }, { level: 0 });
  const check = await readNgArchive(new Blob([archive.slice()]));
  const exact = (name: string, bytes: Uint8Array) =>
    files[name]?.length === bytes.length && files[name].every((v, i) => v === bytes[i]);
  if (check.version !== version || check.copies.length !== Object.keys(files).length - Number(!!macros) ||
      !check.copies.every(copy => exact(path(copy.slot), copy.data)) ||
      (macros ? !check.macros || !exact(BANK, check.macros) : check.macros !== undefined))
    throw new Error('Could not verify the new V20 backup ZIP.');
  return archive;
}

function unpack(bytes: Uint8Array) {
  const seen = new Set<string>();
  try {
    return unzipSync(bytes, { filter: ({ name, size, originalSize, compression }) => {
      const valid = name === META ? size > 0 && size <= 4096 : name === SUM ? size === 64 :
        name === BANK ? size === BANK_SIZE :
        /^slot-[0-7]\.bin$/.test(name) && size === NG_PAIR;
      if (!valid || compression !== 0 || size !== originalSize || seen.has(name) || seen.size >= 11)
        throw new Error('Invalid V20 archive member.');
      seen.add(name);
      return true;
    } });
  } catch { throw new Error('Choose an unmodified V20 backup ZIP.'); }
}

export async function readNgArchive(file: Blob): Promise<NgArchive> {
  if (file.size < NG_PAIR || file.size > MAX_SIZE) throw new Error('Choose a V20 backup ZIP up to 56 KiB.');
  const data = unpack(new Uint8Array(await file.arrayBuffer()));
  if (!data[META] || !data[SUM] || await digest(data[META]) !== new TextDecoder().decode(data[SUM]))
    throw new Error('The V20 backup manifest is missing or damaged.');
  let meta;
  try { meta = JSON.parse(decoder.decode(data[META])); }
  catch { throw new Error('Invalid V20 backup manifest.'); }
  const macros = data[BANK];
  if (meta?.format !== (macros ? WITH_BANK : FORMAT) || !Number.isSafeInteger(meta.created) || meta.created < 0 || meta.created >= 8640000000000000 ||
      !versionOk(meta.version) || !meta.hashes || typeof meta.hashes !== 'object' || Array.isArray(meta.hashes) ||
      Object.keys(meta.hashes).length !== Object.keys(data).length - 2)
    throw new Error('Unexpected V20 backup format or missing slot files.');
  const copies: SavedPair[] = [];
  for (let slot = 0; slot < 8; slot++) {
    const name = path(slot), bytes = data[name];
    if (!bytes) continue;
    if (meta.hashes[name] !== await digest(bytes)) throw new Error('V20 backup checksum mismatch in ' + name + '.');
    copies.push({ slot, data: bytes });
  }
  if (macros && meta.hashes[BANK] !== await digest(macros))
    throw new Error('V20 backup checksum mismatch in ' + BANK + '.');
  if (validate(copies, meta.version, macros) !== meta.mask) throw new Error('The V20 slot list does not match the files.');
  return { created: meta.created, version: meta.version, copies, macros };
}
