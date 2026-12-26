import { crc16 } from '../src/core/bytes';
import type { Transport } from '../src/core/protocol';

/** A narrow wire peer using explicit addresses, independent of the editor layout helpers. */
export function ngExample() {
  const data = new Uint8Array(6144);
  data.set([0x0c, 0x22, 17, 0xa0], 6);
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
  running = 0;
  readonly activations: number[] = [];
  onActivation?: (slot: number) => void;

  onInput(listener: (id: number, data: Uint8Array) => void) {
    const data = new Uint8Array(63);
    data[45] = this.running;
    data[46] = 0xa5;
    listener(1, data);
    return () => {};
  }
  productId = 0x200;
  name = 'Gladiator EVO';
  connected = true;
  readonly calibration: number[] = [];
  readonly lamps: number[][] = [];
  private calibrating = false;
  restarts = 0;
  onRestart?: () => void;
  corrupt = false;
  duplicate = false;
  refuseRestore = false;
  selected: number[] = [];
  reads: number[] = [];
  responses: Uint8Array[] = [];
  readonly records = new Map<number, Uint8Array>();
  readonly writes: number[] = [];
  readonly bank = new Uint8Array(1024).fill(0xff);
  bankReads = 0;
  bankWrites = 0;
  bankMismatch = false;
  bankCallback?: () => void;
  readonly unit = Uint8Array.from({ length: 12 }, (_, n) => n + 20);
  readonly status: number[] = [];
  readonly inventory = new Uint8Array(80);
  inventoryReads = 0;
  corruptInventory = false;
  private requestedInventory = false;
  badReadback = false;
  shortStatus = false;
  refuseFrame = -1;
  sentFrames = 0;
  private incoming?: { at: number; count: number; crc: number; body: Uint8Array };
  constructor() {
    this.bank.fill(0x8a, 944, 960);
    const bytes = ngExample();
    this.records.set(0, bytes.slice(0, 3072));
    for (let i = 0; i < 8; i++) {
      const profile = bytes.slice(3072);
      profile[11] = i;
      this.records.set((i + 1) * 3072, profile);
    }
  }
  async close() {}
  private accept(data: Uint8Array) {
    const write = this.incoming!;
    if (this.sentFrames++ === this.refuseFrame) throw new Error('Interrupted in payload');
    const payload = data.subarray(0, write.body.length - write.count);
    if (data.subarray(payload.length).some(Boolean)) throw new Error('Nonzero V20 padding');
    write.body.set(payload, write.count);
    write.count += payload.length;
    if (write.count < write.body.length) return;
    if (crc16(write.body) !== write.crc) throw new Error('Wrong write checksum');
    if (write.body.length === 1024) {
      this.bank.set(write.body);
      this.bankWrites++;
      if (this.bankMismatch) this.bank[42] ^= 1;
      this.incoming = undefined;
      return;
    }
    this.writes.push(write.at);
    const status = this.status.shift() ?? 0x0088a55a;
    if (status === 0x0088a55a) {
      this.records.set(write.at, write.body);
      if (this.badReadback) write.body[99] ^= 1;
    }
    const reply = new Uint8Array(this.shortStatus ? 4 : 128);
    new DataView(reply.buffer).setUint32(0, status, true);
    this.responses.push(reply);
    this.incoming = undefined;
  }
  async send(data: Uint8Array) {
    if (data.length !== 128 || this.responses.length) throw new Error('Incomplete or premature V20 frame');
    if (this.incoming) return this.accept(data);
    if (data[0] !== 0xa5) throw new Error('Wrong V20 frame.');
    if (data[1] === 0x0a) {
      const count = data[6], end = 7 + count * 4;
      if (count < 1 || count > 30 || data.subarray(end).some(Boolean) || this.incoming || this.calibrating)
        throw new Error('Unexpected V20 lighting command.');
      this.lamps.push([...data.slice(0, end)]);
      return;
    }
    if (data[1] === 0x5a) {
      if (data[2] >= 2 && data[2] <= 4 && this.slot === 0 && !data.subarray(4).some(Boolean)) {
        if (data[3] !== +(data[2] === 4) || (data[2] === 2) === this.calibrating)
          throw new Error('Unexpected V20 calibration command');
        this.calibration.push(data[2] | data[3] << 8);
        this.calibrating = data[2] === 2;
        if (data[2] === 3) {
          // Synthetic change in an otherwise opaque part of the controller record.
          this.records.get(0)![0x346]++;
          this.onRestart?.();
        }
        return;
      }
      if (!data.subarray(2).some(Boolean) && this.slot === 0) {
        this.restarts++;
        this.onRestart?.();
        return;
      }
      if (data[2] === 0x19 && !data.subarray(3).some(Boolean)) {
        if (this.slot !== 0 || this.requestedInventory) throw new Error('Bad unit inventory selector');
        this.requestedInventory = true;
        return;
      }
      if (data[2] === 23 && [0x50, 0xa0].includes(data[3] & 0xf8) && this.slot === 0 && data.subarray(4).some(Boolean)) {
        this.activations.push(data[3]);
        this.running = data[3] & 7;
        this.onActivation?.(this.running);
        return;
      }
      if (data[2] !== 23 || data[3] > 7 || data.subarray(4).some(Boolean)) throw new Error('Unexpected V20 command.');
      if (this.refuseRestore && !data[3]) throw new Error('Disconnected');
      this.selected.push(this.slot = data[3]);
      return;
    }
    const at = data[4] | data[5] << 8, n = data[2] | data[3] << 8;
    if (data[1] === 0x87) {
      if (n !== 1024 || at || this.slot !== 0 || this.running !== 0) throw new Error('Wrong V20 macro address');
      this.incoming = { at, count: 0, crc: data[6] | data[7] << 8, body: new Uint8Array(1024) };
      return this.accept(data.subarray(8));
    }
    if (data[1] === 0xa4) {
      if (n !== 3072 || at !== 0 && at !== 3072 * (1 + this.slot)) throw new Error('Wrong V20 write address');
      this.incoming = { at, count: 0, crc: data[6] | data[7] << 8, body: new Uint8Array(3072) };
      return this.accept(data.subarray(8));
    }
    const handshake = data[1] === 0xcb && n === 120 && !at;
    const bank = data[1] === 0xc6 && n === 1024 && !data.subarray(4).some(Boolean) && this.slot === 0;
    if (bank) { this.bankReads++; this.bankCallback?.(); }
    const inventory = data[1] === 0xd9 && n === 80 && !data.subarray(4).some(Boolean) && this.requestedInventory;
    if (inventory) { this.inventoryReads++; this.requestedInventory = false; }
    if (!bank && !handshake && !inventory && (data[1] !== 0xc2 || n !== 3072 || at !== 0 && at !== 3072 * (1 + this.slot)))
      throw new Error('Unexpected V20 read or a write attempt.');
    if (!bank && !handshake && !inventory) this.reads.push(at);
    const bytes = bank ? this.bank.slice() : inventory ? this.inventory : handshake ? new Uint8Array(n) : this.records.get(this.duplicate ? 0 : at)!.slice();
    if (handshake) bytes.set(this.unit, 88);
    const crc = crc16(bytes);
    const reply = new Uint8Array(Math.ceil((n + 8) / 128) * 128);
    reply.set(data.subarray(0, 6)); reply[0] = 0x5a;
    reply.set([crc & 255, crc >> 8], 6);
    reply.set(bytes, 8);
    if ((at && this.corrupt) || (inventory && this.corruptInventory)) reply[n] ^= 1;
    for (let i = 0; i < reply.length; i += 128) this.responses.push(reply.subarray(i, i + 128));
  }
  async receive() {
    const frame = this.responses.shift();
    if (!frame) throw new Error('Unexpected V20 response request.');
    return frame;
  }
}
