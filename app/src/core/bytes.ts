// The three primitives the protocol and the profile format are built from.
// Each mirrors a routine in VKBDevCfg-C v0.93.89; see docs/PROTOCOL.md.

/** CRC-16/MODBUS, carried in every transfer header. */
export function crc16(data: Uint8Array): number {
  let crc = 0xffff;
  for (const b of data) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc;
}

// Process one byte at a time. One lookup table covers the bit shifts for
// all the profile and device records, including the library transfer worker.
const stm32Table = new Uint32Array(256);
for (let i = 0; i < stm32Table.length; i++) {
  let word = i << 24;
  for (let bit = 0; bit < 8; bit++) word = (word << 1) ^ ((word & 0x80000000) ? 0x04c11db7 : 0);
  stm32Table[i] = word;
}

/** The STM32 hardware CRC: poly 0x04C11DB7, init 0xFFFFFFFF, LE words fed MSB first, no final xor. */
export function crc32Stm32(data: Uint8Array): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let crc = 0xffffffff;
  for (let i = 0; i + 4 <= data.length; i += 4) {
    crc ^= view.getUint32(i, true);
    for (let b = 0; b < 4; b++) crc = (crc << 8) ^ stm32Table[crc >>> 24];
  }
  return crc >>> 0;
}

/** RC4. Returns a new array; the input is not modified. */
export function rc4(data: Uint8Array, key: Uint8Array): Uint8Array {
  const S = new Uint8Array(256);
  for (let i = 0; i < 256; i++) S[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + S[i] + key[i % key.length]) & 0xff;
    [S[i], S[j]] = [S[j], S[i]];
  }
  const out = new Uint8Array(data);
  for (let n = 0, i = 0, j = 0; n < out.length; n++) {
    i = (i + 1) & 0xff;
    j = (j + S[i]) & 0xff;
    [S[i], S[j]] = [S[j], S[i]];
    out[n] ^= S[(S[i] + S[j]) & 0xff];
  }
  return out;
}

const byteHex = Array.from({ length: 256 }, (_, n) => n.toString(16).padStart(2, '0'));
export function hex(b: Uint8Array | number[], sep = ' ') {
  const values = new Array<string>(b.length);
  for (let i = 0; i < b.length; i++) values[i] = byteHex[b[i]] ?? b[i].toString(16).padStart(2, '0');
  return values.join(sep);
}

export function fromHex(s: string): Uint8Array {
  const clean = s.replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
