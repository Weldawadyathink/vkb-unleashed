import { cfgHeaderTail, cfgPayload, NG_HEADER, NG_PAIR } from './block';
import { concat, crc32Stm32, fromHex } from './bytes';

// See docs/CFG-FILE-FORMAT.md. This envelope is used only for the NG two-record file.
const magic = fromHex('31 F5 5D F3 CE 0A A2 0C');
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const checksum = (b: Uint8Array) => ~crc32Stm32(b.subarray(4)) >>> 0;
const transformHeader = (input: Uint8Array) => concat(input.subarray(0, 16), cfgHeaderTail(input.subarray(16, NG_HEADER)));

function checkHeader(header: Uint8Array) {
  if (header.length !== NG_HEADER || !magic.every((value, i) => header[i + 8] === value))
    throw new Error('Unrecognized V20 file header.');
  if (view(header).getUint32(0, true) !== checksum(header))
    throw new Error('The V20 header checksum does not match.');
  if (view(header).getUint16(16, true) !== NG_PAIR)
    throw new Error('This V20 file uses a different record size.');
}

// First four controller bytes contain the file payload checksum in the saved
// form. Reuse an imported header's unknown metadata, never synthesize it on read.
export function readNgFile(file: Uint8Array) {
  if (file.length !== NG_HEADER + NG_PAIR) throw new Error('Expected a 6,208-byte V20 profile.');
  const header = transformHeader(file);
  checkHeader(header);
  const body = file.subarray(NG_HEADER);
  const word = body.subarray(0, 4);
  const data = concat(word, cfgPayload(body.subarray(4), word));
  const crc = checksum(data);
  if (view(header).getUint32(4, true) !== crc || view(data).getUint32(0, true) !== crc)
    throw new Error('The V20 profile checksum does not match. The file may be damaged or use another V20 format. Keep the original and try a raw .bin backup from the same controller.');
  if (!header.subarray(18, 22).every((v, i) => data[i + 4] === v) ||
      view(header).getUint16(22, true) !== data[8] || view(header).getUint16(24, true) !== data[9] || header[26] !== data[10])
    throw new Error('The V20 header and controller record disagree.');
  return { data, header };
}

export function writeNgFile(pair: Uint8Array, originalHeader?: Uint8Array) {
  if (pair.length !== NG_PAIR) throw new Error('Expected two complete V20 records.');
  if (originalHeader) checkHeader(originalHeader);
  const header = originalHeader ? new Uint8Array(originalHeader) : new Uint8Array(NG_HEADER).fill(255);
  const fields = view(header);
  fields.setUint32(4, checksum(pair), true);
  header.set(magic, 8);
  fields.setUint16(16, NG_PAIR, true);
  header.set(pair.subarray(4, 8), 18);
  fields.setUint16(22, pair[8], true);
  fields.setUint16(24, pair[9], true);
  header[26] = pair[10];
  if (!originalHeader) header[27] = 0;
  fields.setUint32(0, checksum(header), true);
  const word = header.subarray(4, 8);
  return concat(transformHeader(header), word, cfgPayload(pair.subarray(4), word));
}
