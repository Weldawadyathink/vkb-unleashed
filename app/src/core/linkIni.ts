import { BOOT_PIDS, VKB_VENDOR_ID } from './webhid';
import { pidText } from './zlink';
import { hostKeys, modifiers, shiftBit, type KeyBinding } from './modifiers';

const limit = 64 * 1024;
const fields = ['kbd1f', 'kbd1_bind', 'kbd2f', 'kbd2_bind'];
const invalid = 'Choose a VKB-Link.ini file with keyboard bindings in [Common].';

function commonSettings(text: string, allowed: readonly string[], invalid: string) {
  if (!text || text.length > limit || text.includes('\0')) throw new Error(invalid);
  let common = false, seen = false;
  const values = new Map<string, string>();
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      common = /^\[common\]$/i.test(line);
      if (common && seen) throw new Error('The INI has more than one Common section.');
      seen ||= common;
      continue;
    }
    if (!common || !line || line[0] === ';' || line[0] === '#') continue;
    const equal = line.indexOf('=');
    const field = (equal < 0 ? line : line.slice(0, equal)).trim().toLowerCase();
    if (!allowed.includes(field)) continue;
    if (values.has(field)) throw new Error('The INI repeats a ' + field + ' setting.');
    if (equal < 0) throw new Error(invalid);
    values.set(field, line.slice(equal + 1).trim());
  }
  return values;
}

/** VKB-Link 0.8.2 reads four zero-based integer menu positions. No other
 * INI option may change the target, start a session or open a listener. */
export function readLinkBindings(text: string): KeyBinding[] {
  const values = new Map<string, number>();
  for (const [field, value] of commonSettings(text, fields, invalid)) {
    if (!/^\d{1,3}$/.test(value) || Number(value) >= (field.endsWith('f') ? hostKeys.length : modifiers.length))
      throw new Error('The INI contains an invalid keyboard or modifier number.');
    values.set(field, Number(value));
  }
  if (!values.has('kbd1f') && !values.has('kbd2f')) throw new Error(invalid);
  // The reader at 0x0040404D through 0x004041E1 defaults missing fields to 0.
  return [1, 2].map(n => ({
    key: hostKeys[values.get('kbd' + n + 'f') ?? 0], index: values.get('kbd' + n + '_bind') ?? 0,
  }));
}

async function openIni(file: Blob) {
  if (file.size > limit) throw new Error('The INI is too large. Choose a file of 64 KiB or less.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  // All keys we recognize contain only ASCII. Legacy Windows text outside
  // these keys can be ignored, including product names in other encodings.
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
    : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

export const openLinkBindings = async (file: Blob) => readLinkBindings(await openIni(file));

export interface LinkPair { source: number; target: number }
const pairKeys = ['source vid', 'source pid', 'target vid', 'target pid'];
function pairId(id: number) {
  if (!Number.isInteger(id) || id < 1 || id > 0xffff || BOOT_PIDS.includes(id))
    throw new Error('Choose a controller pair with valid product IDs. Bootloaders cannot be used for Z-Link.');
  return id;
}

export function readLinkPair(text: string): LinkPair {
  const message = 'Choose a VKB-Link or zLink2 INI with four-digit source and target USB IDs in [Common].';
  const settings = commonSettings(text, pairKeys, message);
  function id(key: string) {
    const value = settings.get(key);
    if (!value || !/^[a-f0-9]{4}$/i.test(value)) throw new Error(message);
    return parseInt(value, 16);
  }
  if (id('source vid') !== VKB_VENDOR_ID || id('target vid') !== VKB_VENDOR_ID)
    throw new Error('Both controllers must use VKB vendor ID ' + pidText(VKB_VENDOR_ID) + '.');
  return { source: pairId(id('source pid')), target: pairId(id('target pid')) };
}

export const openLinkPair = async (file: Blob) => readLinkPair(await openIni(file));

export function writeLinkPair({ source, target }: LinkPair) {
  const vid = pidText(VKB_VENDOR_ID);
  return ['[Common]', 'Source VID=' + vid, 'Source PID=' + pidText(pairId(source)),
    'Target VID=' + vid, 'Target PID=' + pidText(pairId(target)), ''].join('\r\n');
}

export function pairMismatch(pair: LinkPair | undefined, source?: number, target?: number) {
  if (!pair) return '';
  if (target && pair.target !== target)
    return 'The pair expects target ' + pidText(pair.target) + '. This controller is ' + pidText(target) + '.';
  if (source && pair.source !== source)
    return 'The pair expects source ' + pidText(pair.source) + '. This source is ' + pidText(source) + '.';
  return '';
}

export function writeLinkBindings(bindings: KeyBinding[]) {
  if (bindings.length !== 2) throw new Error('Expected two VKB-Link bindings.');
  const lines = ['[Common]'];
  for (const [i, { key, index }] of bindings.entries()) {
    const value = hostKeys.indexOf(key);
    if (value < 0) throw new Error('Choose a supported key.');
    shiftBit(index);
    const name = 'Kbd' + (i + 1);
    lines.push(name + 'F=' + value, name + '_Bind=' + index);
  }
  return lines.join('\r\n') + '\r\n';
}

export function unavailableBindings(bindings: KeyBinding[], mask: number) {
  return bindings.filter(b => b.key !== 'Off' && !(mask & shiftBit(b.index)))
    .map(b => b.key + ' → ' + modifiers[b.index]);
}
