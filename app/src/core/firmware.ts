import { RECORD_SIZE } from './hidLayout';
import { crc32Stm32, hex, rc4 } from './bytes';
import { CATALOG, PACK_SHA256, PACK_SIZE, PACK_VERSION } from './firmware-catalog';
import { DEVELOPER_CATALOG, DEVELOPER_VERSION } from './firmware-developer';
export { PACK_SHA256, PACK_SIZE, PACK_VERSION, DEVELOPER_VERSION };

export { RECORD_SIZE };
export const ENVELOPE = 192;

export type FirmwareModel = Readonly<{
  file: string;
  version: number;
  family: string;
  title: string;
  size: number;
  digest: string;
  pages: number;
}>;

type CatalogEntry = readonly [string, string, number, string, ...number[]];
function modelsFor(entries: readonly CatalogEntry[], version: number): readonly FirmwareModel[] {
  return Object.freeze(entries.map(([file, family, size, digest]) => Object.freeze({
    file, family, size, digest, version, pages: (size - ENVELOPE) / RECORD_SIZE,
    title: file.replace(/^_+|_v2_[\da-f]{2}_[\da-f]\.vkb$/gi, '').replaceAll('_', ' '),
  })));
}

export const MODELS = modelsFor(CATALOG, PACK_VERSION);
export const DEVELOPER_MODELS = modelsFor(DEVELOPER_CATALOG, DEVELOPER_VERSION);
const images = [...MODELS, ...DEVELOPER_MODELS];

export function modelCandidates(name: string, product?: number, version: number = PACK_VERSION, platform = ''): readonly FirmwareModel[] {
  const models = version === PACK_VERSION ? MODELS : version === DEVELOPER_VERSION ? DEVELOPER_MODELS : [];
  const s = (name + ' ' + platform).toLowerCase().replaceAll('_', ' ');
  // Family and revision names take priority over changeable product IDs.
  // "Gunfighter Mk.III" identifies the base, not the BlackBox.
  const revision = /(?:black[ -]?box|\bbb)[ .-]*(?:mk[ .-]*)?(iii|ii|i|[123])\b/.exec(s)?.[1];
  if (revision) {
    const number = revision[0] === 'i' ? revision.length : Number(revision);
    return models.filter(m => m.family === 'BlackBox MK' + number);
  }
  if (/stecs/.test(s)) return models.filter(m => m.family === 'STECS');
  if (/black[ -]?box|\bbb\b|gun[ -]?fighter|t[ -]?rudder/.test(s))
    return models.filter(m => m.family.startsWith('BlackBox') || m.title === 'TinyBox');
  if (/gladiator[ -]?k\b/.test(s)) return models.filter(m => m.title.startsWith('Gladiator-K'));
  if (/gladiator[ -]?mk[ .-]?(2|ii)\b/.test(s)) return models.filter(m => m.title.startsWith('Gladiator-MK2'));
  if (/mamba|king[ -]?cobra|mkxxi|throttle[ -]?box|tiny[ -]?box/.test(s)) {
    const key = s.replace(/[^a-z0-9]/g, '').replace(/(fat|vintage)mamba/, 'mamba$1');
    const first = models.filter(m => m.family === 'First generation');
    if (key.includes('fatkingcobra') || key.includes('kingcobrafat')) return first.filter(m => m.title === 'KingCobra Fat');
    if (key.includes('mamba') && !/blackmamba|mambafat|mambavintage/.test(key)) return first.filter(m => m.title.includes('Mamba'));
    return first.filter(m => m.title !== 'NJoy32' && key.includes(m.title.split(' ')[0].toLowerCase()));
  }
  // GNX panels can be attached to a stick. Conversely a standalone USB
  // controller can report the generic NXT platform.
  const evo = /gladiator.*evo|\bevo\b/.test(s);
  if (!evo && /gladiator.*nxt/.test(s)) return models.filter(m => m.title.startsWith('Gladiator NXT'));
  if (!evo && !/gladiator/.test(s) && /\bgnx\b|gnx usb/.test(s)) return models.filter(m => m.title.startsWith('GNX USB'));
  if (!evo && /\bnxt\b/.test(s)) return models.filter(m => m.title.startsWith('Gladiator NXT'));
  if (evo || /gladiator.*omni/.test(s) || [0x0200, 0x0201, 0x3200, 0x3201].includes(product ?? -1)) {
    const omni = /omni|\bota\b/.test(s) || product === 0x3200 || product === 0x3201;
    return models.filter(m => m.title.startsWith('Gladiator EVO') && m.title.includes('OTA') === omni);
  }
  if (/gladiator/.test(s)) return models.filter(m => /Gladiator/.test(m.title));
  return [];
}

/** Only the transport envelope is handled here. Preserve every vendor record and its order. */
export type FirmwareData = Readonly<{ signature: Uint8Array; info: Uint8Array; records: Uint8Array }>;
export function validateRecords(records: Uint8Array, count: number) {
  if (!Number.isInteger(count) || count < 1 || count > 512 ||
      records.length !== RECORD_SIZE * count || (records[5] | records[6] << 8) !== count)
    throw new Error('Firmware record count does not match the file.');
  const used = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const p = records.subarray(i * RECORD_SIZE, i * RECORD_SIZE + 16);
    const address = (p[1] ^ p[2] ^ p[8] ^ p[13]) | (p[0] ^ p[3] ^ p[7] ^ p[13]) << 8;
    if (address >= count || used[address] || (!i && address !== 0)) throw new Error('Invalid firmware record address or order.');
    used[address] = 1;
  }
}

export async function sha256(data: Uint8Array) {
  if (!globalThis.crypto?.subtle) throw new Error('Open the secure site or desktop app to verify firmware.');
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data.slice())), '');
}

export type FirmwareImage = Readonly<{ model: FirmwareModel; version: number }>;
const verified = new WeakMap<FirmwareImage, FirmwareData>();

export function firmwareData(image: FirmwareImage): FirmwareData {
  const data = verified.get(image);
  if (!data) throw new Error('Choose a verified VKB image before connecting the bootloader.');
  return { signature: data.signature.slice(), info: data.info.slice(), records: data.records.slice() };
}

async function checked(model: FirmwareModel, data: Uint8Array): Promise<FirmwareImage> {
  if (!images.includes(model) || data.length !== model.size || await sha256(data) !== model.digest)
    throw new Error('Firmware does not match the selected VKB image.');
  const wrapper = data.subarray(112, 144);
  const records = rc4(data.subarray(ENVELOPE), wrapper);
  validateRecords(records, model.pages);
  const image = Object.freeze({ model, version: model.version });
  verified.set(image, {
    signature: data.slice(176, 192),
    info: rc4(wrapper, new Uint8Array(8).fill(0xa5)).slice(0, 24),
    records,
  });
  return image;
}

export function infoRecord(info: Uint8Array, now: Date) {
  if (info.length !== 24 || !Number.isFinite(now.getTime())) throw new Error('Invalid programming metadata.');
  const bytes = new Uint8Array(36), view = new DataView(bytes.buffer);
  bytes.set(info);
  // TDateTime stores local days since 1899-12-30, including the fractional day.
  view.setFloat64(24, 25569 + (now.getTime() - now.getTimezoneOffset() * 60000) / 86400000, true);
  view.setUint32(32, crc32Stm32(bytes.subarray(0, 32)), true);
  return bytes;
}

export type FirmwareChoice = { models: readonly FirmwareModel[]; select: (model: FirmwareModel) => Promise<FirmwareImage> };
/** Only after authenticating the whole ZIP, inflate a single known member at its pinned offset. */
export async function openFirmware(file: Blob): Promise<FirmwareChoice> {
  if (file.size !== PACK_SIZE && !images.some(m => m.size === file.size) &&
      !(await import('./firmware-ng')).NG_ARCHIVE.some((entry) => file.size === entry[2]) &&
      !(await import('./firmware-history')).HISTORY.some(([, size, , , files]) =>
        file.size === size || files.some(([, length]) => file.size === length)))
    throw new Error('Choose the original VKB 2.20.C ZIP or an extracted .vkb image. Unexpected file size.');
  const buffer = new Uint8Array(await file.arrayBuffer());
  const digest = await sha256(buffer);
  if (digest === PACK_SHA256) {
    return {
      models: MODELS,
      async select(model) {
        const entry = CATALOG[MODELS.indexOf(model)];
        if (!entry) throw new Error('Unknown firmware.');
        if (typeof DecompressionStream === 'undefined') throw new Error('Extract the ZIP first and open an individual .vkb file.');
        const [, , , , offset, compressed] = entry;
        const stream = new Blob([buffer.subarray(offset, offset + compressed)]).stream();
        const bytes = await new Response(stream.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
        return checked(model, new Uint8Array(bytes));
      },
    };
  }
  const model = images.find(m => m.digest === digest);
  if (!model) {
    const { NG_ARCHIVE } = await import('./firmware-ng');
    if (NG_ARCHIVE.some(([,,, expected]) => digest === expected))
      throw new Error('This is archived V20 test firmware. Installation is unsupported. Use Firmware guide to identify the file.');
    const { HISTORY } = await import('./firmware-history');
    if (HISTORY.some(([, , hash, , files]) => hash === digest || files.some(([, , h]) => h === digest)))
      throw new Error('This is historical firmware. Installation and recovery are unsupported. Use Firmware guide to identify the file.');
    throw new Error('SHA-256 mismatch. Use the original 2.20.C ZIP or an unchanged 2.20.C or 2.22.9 image.');
  }
  return { models: [model], select: m => checked(m, buffer) };
}
