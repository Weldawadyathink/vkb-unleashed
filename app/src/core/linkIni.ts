import { hostKeys, modifiers, shiftBit, type KeyBinding } from './modifiers';

const limit = 64 * 1024;
const fields = ['kbd1f', 'kbd1_bind', 'kbd2f', 'kbd2_bind'];
const invalid = 'Choose a VKB-Link.ini file with keyboard bindings in [Common].';

/** VKB-Link 0.8.2 reads four zero-based integer menu positions. No other
 * INI option may change the target, start a session or open a listener. */
export function readLinkBindings(text: string): KeyBinding[] {
  if (!text || text.length > limit || text.includes('\0')) throw new Error(invalid);
  let common = false, seen = false;
  const values = new Map<string, number>();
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
    if (!fields.includes(field)) continue;
    if (values.has(field)) throw new Error('The INI repeats a keyboard setting.');
    const value = line.slice(equal + 1).trim();
    if (equal < 0 || !/^\d{1,3}$/.test(value) ||
        Number(value) >= (field.endsWith('f') ? hostKeys.length : modifiers.length))
      throw new Error('The INI contains an invalid keyboard or modifier number.');
    values.set(field, Number(value));
  }
  if (!values.has('kbd1f') && !values.has('kbd2f')) throw new Error(invalid);
  // The reader at 0x0040404D through 0x004041E1 defaults missing fields to 0.
  return [1, 2].map(n => ({
    key: hostKeys[values.get('kbd' + n + 'f') ?? 0], index: values.get('kbd' + n + '_bind') ?? 0,
  }));
}

export async function openLinkBindings(file: Blob) {
  if (file.size > limit) throw new Error('The INI is too large. Choose a file of 64 KiB or less.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  // All keys we recognize contain only ASCII. Legacy Windows text outside
  // these keys can be ignored, including product names in other encodings.
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
    : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
  return readLinkBindings(new TextDecoder(encoding).decode(bytes));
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
