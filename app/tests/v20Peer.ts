import { crc16 } from '../src/core/bytes';
import type { Transport } from '../src/core/protocol';

/** A narrow wire peer using explicit addresses, independent of the editor layout helpers. */
export function ngExample() {
  const data = new Uint8Array(6144);
  data[8] = 17;
  for (let i = 0; i < 32; i++) {
    data[3072 + 416 + i * 4] = 32 + i;
    data[3072 + 417 + i * 4] = 1;
    data[3072 + 418 + i * 4] = 12;
  }
  data.fill(128, 3072 + 544, 3072 + 624);
  data.fill(255, 3072 + 1728, 3072 + 1984);
  return data;
}

export class V20Peer implements Transport {
  pace = 0;
  slot = 0;
  corrupt = false;
  duplicate = false;
  refuseRestore = false;
  selected: number[] = [];
  reads: number[] = [];
  responses: Uint8Array[] = [];
  async close() {}
  async send(data: Uint8Array) {
    if (data.length !== 128 || data[0] !== 0xa5) throw new Error('Wrong V20 frame.');
    if (data[1] === 0x5a) {
      if (data[2] !== 23 || data[3] > 7 || data.subarray(4).some(Boolean)) throw new Error('Unexpected V20 command.');
      if (this.refuseRestore && !data[3]) throw new Error('Disconnected');
      this.selected.push(this.slot = data[3]);
      return;
    }
    const at = data[4] | data[5] << 8, n = data[2] | data[3] << 8;
    const handshake = data[1] === 0xcb && n === 120 && !at;
    if (!handshake && (data[1] !== 0xc2 || n !== 3072 || at !== 0 && at !== 3072 * (1 + this.slot)))
      throw new Error('Unexpected V20 read or a write attempt.');
    if (!handshake) this.reads.push(at);
    const source = ngExample();
    const bytes = handshake ? new Uint8Array(n) : at && !this.duplicate ? source.slice(3072) : source.slice(0, 3072);
    if (at && !this.duplicate) bytes[11] = this.slot;
    const crc = crc16(bytes);
    const reply = new Uint8Array(Math.ceil((n + 8) / 128) * 128);
    reply.set(data.subarray(0, 6)); reply[0] = 0x5a;
    reply.set([crc & 255, crc >> 8], 6);
    reply.set(bytes, 8);
    if (at && this.corrupt) reply[n] ^= 1;
    for (let i = 0; i < reply.length; i += 128) this.responses.push(reply.subarray(i, i + 128));
  }
  async receive() {
    const frame = this.responses.shift();
    if (!frame) throw new Error('Unexpected V20 response request.');
    return frame;
  }
}
