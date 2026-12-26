// NJoy32 parameter blocks and their .cfg containers.
import { concat, crc32Stm32, fromHex, rc4 } from './bytes';

export const BLOCK_SIZE = 0x1000;
export const NG_RECORD = 0xc00;
export const NG_PAIR = NG_RECORD * 2;
export const NG_HEADER = 64;
export const PROFILE_ACCEPT = '.cfg,.bak,.bin';
export function profileBaseName(name: string, v20 = false) {
  const base = name.replace(/\.(?:cfg|bin)(?:\.bak)?$|\.bak$/i, '');
  return v20 && base !== name ? base.replace(/-v20$/i, '') : base;
}

export const isPairFile = (file: File) =>
  (file.size === NG_PAIR && /\.bin$/i.test(file.name)) ||
  (file.size === NG_PAIR + NG_HEADER && /\.(?:cfg|bak)$/i.test(file.name));
export const XT_SIZE = 0x800;
export const CLASSIC_SIZE = 0x400;
export const profileSizes = [BLOCK_SIZE, XT_SIZE, CLASSIC_SIZE] as const;
export type ProfileSize = (typeof profileSizes)[number];
export const isProfileSize = (size: number): size is ProfileSize =>
  size === BLOCK_SIZE || size === XT_SIZE || size === CLASSIC_SIZE;
export const hasProfileSelector = (b: Uint8Array) => b.length === BLOCK_SIZE && firmwareWord(b) > 0x219e;
export const axisCount = (b: Uint8Array) => b.length === CLASSIC_SIZE ? 8 : 16;
export const hatCount = (b: Uint8Array) => b.length === CLASSIC_SIZE ? 2 : 4;
export function formatName(size: number) {
  return size === BLOCK_SIZE ? 'XT2' : size === XT_SIZE ? 'XT' : size === CLASSIC_SIZE ? 'Classic' : 'Unknown';
}
export function descriptorSize(value: string) {
  const generation = value.trim().toUpperCase();
  // Do not infer the size of a future XT generation from its first two letters.
  if (/^XT2(?:$|[ ._-])/.test(generation)) return BLOCK_SIZE;
  if (/^XT(?:$|[ ._-])/.test(generation)) return XT_SIZE;
  if (generation === 'CLASSIC') return CLASSIC_SIZE;
  if (generation.startsWith('V20')) return NG_RECORD;
}

/** 16-byte constant behind the .cfg cipher; bytes 7..10 are replaced by the file's CRC word. */
const CFG_KEY = fromHex('f35df531f0a8dbbcbbafcd0303713a7f');

const u32le = (n: number) => new Uint8Array([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, n >>> 24]);
const readU32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at, true);

// Early NJoy32 profiles, including 4 KiB BlackBox files, use variable
// device-owned bytes at 0–1. File and block CRCs are checked separately.
export function looksLikeBlock(b: Uint8Array) {
  if (b.length < 12) return false;
  if (b[0] === 0xff && b[1] === 0xff) return true;
  // Verified in Gunfighter MCG Ultimate (2.11.8), Gladiator NXT and
  // EVO OT (2.12.2) files. Keep the marker and generation constraints.
  if (b.length === BLOCK_SIZE) return (b[2] === 0x0c || b[2] === 0x11) && b[3] === 0xff && (b[9] >>> 4) === 2;
  return (b.length === CLASSIC_SIZE || b.length === XT_SIZE) &&
    b[2] > 0 && b[2] !== 0xff && (b[9] >>> 4 === 1 || b[9] >>> 4 === 2);
}
// Both versions of the NG converter move type 2 → 8 and firmware 8–9 → 6–7.
// Type and the adjacent marker must never be used for V20 version checks.
export const typeId = (block: Uint8Array) => block[block.length === NG_PAIR ? 8 : 2];
export function firmwareWord(block: Uint8Array) {
  const at = block.length === NG_PAIR ? 6 : 8;
  return block[at] | (block[at + 1] << 8);
}
export const hasButtonExtension = (b: Uint8Array) => b.length === BLOCK_SIZE && firmwareWord(b) >= 0x2130;
export function firmwareText(block: Uint8Array): string {
  return formatFirmware(firmwareWord(block));
}
export function formatFirmware(fw: number): string {
  return `${(fw >> 12).toString(16)}.${((fw >> 4) & 0xff).toString(16).padStart(2, '0')}.${(fw & 0xf).toString(16).toUpperCase()}`;
}

/** The CRC-32 the device keeps at block[4:8]; it covers block[8:]. */
export const blockCrc = (block: Uint8Array) => crc32Stm32(block.subarray(8));
export const blockCrcOk = (block: Uint8Array) => block.length >= 12 && block.length % 4 === 0 && blockCrc(block) === readU32(block, 4);

/** Return a copy with block[4:8] set to the CRC the device would compute. */
export function withFixedCrc(block: Uint8Array): Uint8Array {
  const out = new Uint8Array(block);
  out.set(u32le(blockCrc(out)), 4);
  return out;
}

// Shared with the documented V20 envelope. Its controller and profile records
// use a different checksum layout, so keep the single-block APIs size restricted.
export const cfgPayload = (data: Uint8Array, crcWord: Uint8Array) =>
  rc4(data, concat(CFG_KEY.subarray(0, 7), crcWord, CFG_KEY.subarray(11, 13)));
export const cfgHeaderTail = (data: Uint8Array) => rc4(data, CFG_KEY.subarray(0, 15));

/** .cfg bytes -> parameter block (with the device CRC filled in). Throws if the file CRC fails. */
export function cfgDecrypt(file: Uint8Array): Uint8Array {
  checkSize(file.length);
  const crcWord = file.slice(0, 4);
  const plain = cfgPayload(file.subarray(4), crcWord);
  if (((crc32Stm32(plain) ^ 0xffffffff) >>> 0) !== readU32(crcWord, 0))
    throw new Error('Not a profile this tool understands: the file checksum does not match.');
  const block = withFixedCrc(concat(plain.subarray(0, 4), crcWord, plain.subarray(4)));
  if (!looksLikeBlock(block)) throw new Error('This file uses an unsupported profile header.');
  return block;
}

/** Parameter block -> .cfg bytes, identical to what VKBDevCfg writes. block[4:8] is ignored. */
export function cfgEncrypt(block: Uint8Array): Uint8Array {
  checkSize(block.length);
  if (!looksLikeBlock(block)) throw new Error('This is not a VKB parameter block.');
  const plain = concat(block.subarray(0, 4), block.subarray(8));
  const crcWord = u32le((crc32Stm32(plain) ^ 0xffffffff) >>> 0);
  return concat(crcWord, cfgPayload(plain, crcWord));
}

function checkSize(size: number) {
  if (!isProfileSize(size)) throw new Error(`Expected a 1024, 2048 or 4096 byte NJoy32 profile. This file has ${size} bytes.`);
}

export async function readProfile(file: Blob): Promise<Uint8Array> {
  if ('name' in file && typeof file.name === 'string' && /\.dtb$/i.test(file.name))
    throw new Error('Open a .dtb detent database from Home or use the TECS file editor.');
  checkSize(file.size);
  return loadBlockFile(new Uint8Array(await file.arrayBuffer()));
}

/** A file CRC can also start with FF FF. Only accept a raw block if its own CRC matches. */
export function loadBlockFile(data: Uint8Array): Uint8Array {
  checkSize(data.length);
  if (looksLikeBlock(data) && blockCrcOk(data)) return new Uint8Array(data);
  return cfgDecrypt(data);
}

export interface DiffRun { start: number; end: number }

/** Runs of differing bytes from offset 8 (the header's CRC word follows from the rest). */
export function diffBlocks(a: Uint8Array, b: Uint8Array): DiffRun[] {
  const runs: DiffRun[] = [];
  for (let i = 8; i < Math.min(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    const last = runs[runs.length - 1];
    if (last && i <= last.end + 1) last.end = i;
    else runs.push({ start: i, end: i });
  }
  return runs;
}

/** Shared by full transfers and the field-by-field rebuild preview. */
export function modelRefusal(current: Uint8Array, next: Uint8Array): string | null {
  if (!isProfileSize(current.length) || !looksLikeBlock(current) || !blockCrcOk(current))
    return 'The controller configuration is incomplete or damaged. Read it again before writing.';
  if (next.length !== current.length) return `The profile is ${next.length} bytes. This controller uses ${current.length}.`;
  if (!looksLikeBlock(next)) return 'The data does not start like a parameter block.';
  if (typeId(next) !== typeId(current))
    return `This configuration is for a different model (type 0x${typeId(next).toString(16)}, stick is 0x${typeId(current).toString(16)}). The stick would not refuse it, so this tool does.`;
  if (current[0] !== next[0] || current[1] !== next[1] || current[3] !== next[3])
    return 'This profile changes the device-owned header. Open it separately.';
  return null;
}

/** A transfer, including one made from a rebuilt draft, always requires matching firmware. */
export function writeRefusal(current: Uint8Array, next: Uint8Array): string | null {
  const mismatch = modelRefusal(current, next);
  if (mismatch) return mismatch;
  if (firmwareWord(next) !== firmwareWord(current))
    return `This configuration is for firmware ${firmwareText(next)}; the stick runs ${firmwareText(current)}.`;
  return null;
}

/** Merging a file is safe; actually disabling the interface we need to verify a write isn't. */
export function transferRefusal(current: Uint8Array, next: Uint8Array) {
  const reason = writeRefusal(current, next);
  if (reason) return reason;
  if ((next[0xb] & 2) && !(current[0xb] & 2))
    return 'This profile hides the vendor interface used to reconnect. Use Keep calibration when importing this profile.';
  return null;
}
