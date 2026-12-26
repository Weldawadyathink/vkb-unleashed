import type { Capability } from './metadata';

export type ProfileNames = ReadonlyMap<number, string>;
export const MAX_PROFILE_NAME = 120;
export const PROFILE_NAMES_LIMIT = 256 * 1024;
export const nameEncodings = {
  auto: 'Automatic · UTF-8 or UTF-16',
  'windows-1252': 'Western European · Windows-1252',
  'windows-1251': 'Cyrillic · Windows-1251',
  'windows-1250': 'Central European · Windows-1250',
  gb18030: 'Chinese · GB18030',
  shift_jis: 'Japanese · Shift JIS',
};
export type NameEncoding = keyof typeof nameEncodings;

export function checkedName(id: number, raw: string) {
  const value = raw.trim();
  if (!Number.isInteger(id) || id < 0 || id > 255) throw new Error('Choose a profile ID from 0 to 255.');
  if (!value || value.length > MAX_PROFILE_NAME || /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(value))
    throw new Error('Use 1 to 120 visible characters for ID ' + id + '.');
  if (/^(['"]).*\1$/.test(value)) throw new Error('Remove the enclosing quotes on the name for ID ' + id + '.');
  return value;
}

/** Only read Profile N entries. A zconfig.ini may contain unrelated application preferences. */
export function parseProfileNames(text: string): ProfileNames {
  if (text.length > PROFILE_NAMES_LIMIT || text.includes('\0')) throw new Error('Expected a text INI file up to 256 KiB.');
  const names = new Map<number, string>();
  let active = false;
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      active = /^\[(?:ProfileNames|Profiles|User)\]$/i.test(line);
      continue;
    }
    if (!active || !/^Profile\s+\d/i.test(line)) continue;
    const m = /^Profile\s+(\d{1,3})\s*=(.*)$/i.exec(line);
    if (!m) throw new Error('Expected a profile entry such as Profile 1=Simulator.');
    const id = Number(m[1]);
    const name = m[2].trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    if (!name) continue;
    if (names.has(id)) throw new Error('The file has more than one name for profile ID ' + id + '.');
    names.set(id, checkedName(id, name));
  }
  if (!names.size) throw new Error('No Profile N names found in [ProfileNames], [Profiles] or [User].');
  return names;
}

export function decodeProfileNames(data: Uint8Array, encoding: NameEncoding = 'auto') {
  if (data.length > PROFILE_NAMES_LIMIT) throw new Error('Choose a profile name INI file up to 256 KiB.');
  const format = data[0] === 255 && data[1] === 254 ? 'utf-16le'
    : data[0] === 254 && data[1] === 255 ? 'utf-16be'
    : encoding === 'auto' ? 'utf-8' : encoding;
  let text;
  try { text = new TextDecoder(format, { fatal: true }).decode(data); }
  catch { throw new Error('Choose the text encoding used by your Windows file.'); }
  return parseProfileNames(text);
}

export function nameIni(names: ProfileNames) {
  return ['[ProfileNames]', ...[...names].sort(([a], [b]) => a - b).map(([id, name]) =>
    'Profile ' + id + '=' + checkedName(id, name))].join('\r\n') + '\r\n';
}

/** Windows INI APIs recognize Unicode files with a UTF-16LE byte-order mark. */
export function profileNameFile(names: ProfileNames) {
  const text = '\ufeff' + nameIni(names);
  const data = new Uint8Array(text.length * 2);
  const view = new DataView(data.buffer);
  for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), true);
  return data;
}

export function mergeProfileNames(before: ProfileNames, incoming: ProfileNames, replace: boolean) {
  const next = new Map(before), conflicts: number[] = [];
  let added = 0;
  for (const [id, name] of incoming) {
    if (before.get(id) === name) continue;
    if (before.has(id)) {
      conflicts.push(id);
      if (!replace) continue;
    } else added++;
    next.set(id, name);
  }
  return { next, conflicts, added, changes: added + (replace ? conflicts.length : 0) };
}

export function slotLabel(info: Capability | undefined, slot: number, names: ProfileNames) {
  const original = info?.profiles[slot] ?? '';
  const id = info?.profileIds[slot];
  // VKB-Link falls back to the controller's original description for ID 0.
  if (!id) return original;
  const local = names.get(id);
  return ['ID ' + id, local, original !== local && original].filter(Boolean).join(' · ');
}
