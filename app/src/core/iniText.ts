export const iniEncodings = {
  auto: 'Automatic · UTF-8 or UTF-16',
  'windows-1252': 'Western European · Windows-1252',
  'windows-1251': 'Cyrillic · Windows-1251',
  'windows-1250': 'Central European · Windows-1250',
  gb18030: 'Chinese · GB18030',
  shift_jis: 'Japanese · Shift JIS',
};
export type IniEncoding = keyof typeof iniEncodings;

export function decodeIniText(data: Uint8Array, encoding: IniEncoding = 'auto') {
  const format = data[0] === 255 && data[1] === 254 ? 'utf-16le'
    : data[0] === 254 && data[1] === 255 ? 'utf-16be'
    : encoding === 'auto' ? 'utf-8' : encoding;
  try { return new TextDecoder(format, { fatal: true }).decode(data); }
  catch { throw new Error('Choose the text encoding used by your Windows file.'); }
}

/** Windows INI APIs recognize Unicode files with a UTF-16LE byte-order mark. */
export function unicodeIniFile(content: string) {
  const text = '\ufeff' + content;
  const data = new Uint8Array(text.length * 2);
  const view = new DataView(data.buffer);
  for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), true);
  return data;
}
