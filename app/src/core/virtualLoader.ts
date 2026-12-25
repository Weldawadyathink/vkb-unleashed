import { crc32Stm32, rc4 } from './bytes';
import { RECORD_SIZE, type FirmwareData } from './firmware';
import type { LoaderIO } from './bootloader';

export function rehearsalImage(count = 64): FirmwareData {
  const records = new Uint8Array(count * RECORD_SIZE);
  for (let i = 0; i < count; i++) {
    records[i * RECORD_SIZE + 1] = i;
    records[i * RECORD_SIZE + 3] = i >> 8;
  }
  records[5] = count; records[6] = count >> 8;
  return { records, signature: new Uint8Array(16), info: new Uint8Array(24) };
}

type Faults = {
  identity?: boolean; signature?: boolean; rejectAt?: number; failAt?: number;
  crc?: boolean; status?: boolean; busy?: number;
};
const u32 = (b: Uint8Array, at: number, n: number) => new DataView(b.buffer).setUint32(at, n, true);

/** In-memory peer for the update rehearsal. It has no HID handle. */
export class VirtualLoader implements LoaderIO {
  private reply = new Uint8Array(RECORD_SIZE);
  private expected = 0;
  private stage: 'identify' | 'program' | 'verify' | 'restart' | 'end' = 'identify';
  private waiting = 0;
  private readonly faults: Faults;
  readonly token: Uint8Array;
  readonly pages: Uint8Array[] = [];
  prepared = false;
  restarted = false;
  closed = false;

  constructor(token: Uint8Array, faults: Faults = {}) {
    this.token = token.slice(); this.faults = faults;
  }

  async send(b: Uint8Array) {
    if (this.closed || this.stage === 'end' || b.length !== RECORD_SIZE) throw new Error('Unexpected loader transfer.');
    const reply = this.reply = new Uint8Array(RECORD_SIZE);
    reply[0] = 0x5a;
    if (this.stage === 'program') {
      this.pages.push(b.slice());
      const n = this.pages.length;
      if (n === 1) {
        this.expected = b[5] | b[6] << 8;
        this.waiting = this.faults.busy ?? 0;
      }
      if (this.faults.failAt === n) throw new Error('Simulated cable disconnect.');
      if (this.faults.rejectAt !== n) reply.set([0x10, 0xad], 1);
      if (n === this.expected) this.stage = 'verify';
      return;
    }
    if (b[0] !== 0xa5) throw new Error('Missing loader prefix.');
    if (this.stage === 'identify' && b[1] === 0x1d && b[2] === 0x1d) {
      reply[1] = 0x1d;
      reply.set(rc4(this.token, b.slice(20, 38 + (b[19] & 127))), 2);
      u32(reply, 18, crc32Stm32(this.token));
      if (this.faults.identity) reply[18] ^= 1;
      return;
    }
    const received = rc4(b.slice(4, 20), b.slice(1, 4));
    if (!this.token.every((v, i) => v === received[i])) throw new Error('Wrong loader identity.');
    if (this.stage === 'identify' && b[1] === 0xfe && b[2] === 0xed && b[3] === 1) {
      const sig = rc4(b.slice(20, 52), this.token.slice(0, 15));
      const info = rc4(b.slice(52, 84), this.token.slice(0, 13));
      if (this.faults.signature || !sig.subarray(0, 16).every((v, i) => v === sig[i + 16]) ||
          crc32Stm32(info) !== new DataView(b.buffer, b.byteOffset).getUint32(84, true)) {
        reply.set([0xfa, 0x11], 1); return;
      }
      reply.set([0xfe, 0xed], 1);
      this.prepared = true; this.stage = 'program'; return;
    }
    if (this.stage === 'verify' && b[1] === 0x51 && b[2] === 0x68) {
      const info = new Uint8Array(256);
      const checksum = crc32Stm32(this.pages[this.pages.length - 1]);
      u32(reply, 4, checksum);
      u32(info, 0xa0, this.faults.crc ? checksum ^ 1 : checksum);
      reply.set(rc4(info, this.token.slice(0, 5 + (b[3] >> 5))), 8);
      u32(reply, 264, crc32Stm32(info));
      if (this.faults.status) reply[265] ^= 1;
      this.stage = 'restart'; return;
    }
    if ((this.stage === 'restart' || this.stage === 'identify') && b[1] === 0x5a && b[2] === 0xa5) {
      this.restarted = true; this.stage = 'end'; return;
    }
    throw new Error('Unexpected loader command at ' + this.stage);
  }
  async receive() {
    if (this.closed) throw new Error('Loader closed.');
    if (this.waiting > 0) { this.waiting--; return new Uint8Array(RECORD_SIZE); }
    return this.reply.slice();
  }
  async close() { this.closed = true; }
}
