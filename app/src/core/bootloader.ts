import { crc32Stm32, rc4 } from './bytes';
import { firmwareData, infoRecord, RECORD_SIZE, sha256, validateRecords, type FirmwareData, type FirmwareImage } from './firmware';
import { sleep } from './protocol';
import { VirtualLoader, rehearsalImage } from './virtualLoader';

// ZBootloader2 1.96. The boot device is a different USB interface with 272-byte feature payloads.
export type LoaderIO = {
  send: (data: Uint8Array) => Promise<void>;
  receive: () => Promise<Uint8Array>;
  close: () => Promise<void>;
};
export type FlashProgress = (step: string) => void;
const has = (data: Uint8Array, ...prefix: number[]) => prefix.every((v, i) => data[i] === v);
const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at, true);
const randomFrame = () => crypto.getRandomValues(new Uint8Array(RECORD_SIZE));

function command(token: Uint8Array, a: number, b: number, c: number) {
  const frame = randomFrame();
  frame.set([0xa5, a, b, c]);
  frame.set(rc4(token, frame.subarray(1, 4)), 4);
  return frame;
}

function prepare(token: Uint8Array, data: FirmwareData) {
  const frame = command(token, 0xfe, 0xed, 1);
  const signature = new Uint8Array(32);
  signature.set(data.signature);
  signature.set(data.signature, 16);
  frame.set(rc4(signature, token.subarray(0, 15)), 20);
  const info = infoRecord(data.info, new Date());
  frame.set(rc4(info.subarray(0, 32), token.subarray(0, 13)), 52);
  frame.set(info.subarray(32), 84);
  return frame;
}

/** Never retry a programming write. Only read acknowledgements may be polled. */
export class Bootloader {
  #io: LoaderIO;
  #busy = false;
  #closed = false;
  #used = false;
  #wait: (ms: number) => Promise<void>;

  constructor(io: LoaderIO) {
    this.#io = io;
    this.#wait = io instanceof VirtualLoader ? async () => {} : sleep;
  }

  private async reply() {
    const bytes = await this.#io.receive();
    if (bytes.length !== RECORD_SIZE) throw new Error('Invalid bootloader acknowledgement size.');
    return bytes;
  }

  private async identify() {
    const frame = randomFrame();
    frame.set([0xa5, 0x1d, 0x1d]);
    const length = (frame[19] & 0x7f) + 18;
    await this.#io.send(frame);
    await this.#wait(10);
    const reply = await this.reply();
    if (!has(reply, 0x5a, 0x1d)) throw new Error('Bootloader did not identify itself.');
    const token = rc4(reply.subarray(2, 18), frame.subarray(20, 20 + length));
    if (crc32Stm32(token) !== u32(reply, 18) || token.subarray(0, 12).every(v => !v || v === 0xff))
      throw new Error('Bootloader identity checksum failed.');
    return { token, unit: await sha256(token.subarray(0, 12)) };
  }

  private async transaction<T>(work: () => Promise<T>) {
    if (this.#busy || this.#used || this.#closed) throw new Error('Reconnect the bootloader before another operation.');
    this.#busy = true;
    try { return await work(); }
    finally { this.#busy = false; }
  }

  inspect() { return this.transaction(async () => (await this.identify()).unit); }

  restart(expected: string) {
    return this.transaction(async () => {
      const { token, unit } = await this.identify();
      if (!expected || unit !== expected) throw new Error('The selected bootloader belongs to a different controller.');
      this.#used = true;
      await this.#io.send(command(token, 0x5a, 0xa5, randomFrame()[3]));
    });
  }

  private async verify(token: Uint8Array) {
    const nonce = randomFrame()[3] & 0xf8;
    const query = command(token, 0x51, 0x68, nonce);
    await this.#io.send(query);
    await this.#wait(22);
    const reply = await this.reply();
    const info = rc4(reply.subarray(8, 264), token.subarray(0, (nonce >> 5) + 5));
    if (crc32Stm32(info) !== u32(reply, 264)) throw new Error('Bootloader status checksum failed.');
    if (u32(reply, 4) !== u32(info, 0xa0)) throw new Error('Installed firmware checksum failed.');
  }

  async program(expected: string, image: FirmwareImage | undefined, progress: FlashProgress) {
    return this.transaction(async () => {
      // Only a simulator accepts synthetic input. All USB images come from the verified catalog.
      const data = image ? firmwareData(image) : this.#io instanceof VirtualLoader ? rehearsalImage() : undefined;
      if (!data) throw new Error('Choose a verified VKB image.');
      const count = data.records.length / RECORD_SIZE;
      validateRecords(data.records, count);
      progress('Checking bootloader identity…');
      const { token, unit } = await this.identify();
      if (!expected || unit !== expected) throw new Error('The selected bootloader belongs to a different controller.');
      progress('Checking firmware signature with the controller…');
      this.#used = true;
      await this.#io.send(prepare(token, data));
      await this.#wait(20);
      const status = await this.reply();
      if (has(status, 0x5a, 0xfa, 0x11)) throw new Error('The controller rejected the firmware signature. Check your model and hardware revision.');
      if (!has(status, 0x5a, 0xfe, 0xed)) throw new Error('Bootloader refused the firmware. No programming records were sent.');
      await this.#wait(25);
      let last = -1;
      for (let i = 0; i < count; i++) {
        const percent = Math.floor(i * 100 / count);
        if (last !== percent) {
          last = percent;
          progress(!i ? 'Erasing application memory…' : 'Programming firmware · ' + percent + '%');
        }
        await this.#io.send(data.records.subarray(i * RECORD_SIZE, (i + 1) * RECORD_SIZE));
        let ok = false;
        for (let attempt = 0; attempt < (i ? 1 : 5); attempt++) {
          if (attempt) await this.#wait(25);
          if (has(await this.reply(), 0x5a, 0x10, 0xad)) { ok = true; break; }
        }
        if (!ok) throw new Error(i ? 'Record ' + (i + 1) + ' was not accepted.' : 'The bootloader did not confirm erasure.');
      }
      progress('Checking the installed firmware checksum…');
      await this.#wait(16);
      await this.reply();
      await this.verify(token);
      progress('Firmware checksum verified. Restarting the controller…');
      await this.#wait(2500);
      await this.#io.send(command(token, 0x5a, 0xa5, randomFrame()[3]));
    });
  }

  async close() {
    if (this.#busy) throw new Error('A firmware operation is still running.');
    if (!this.#closed) {
      this.#closed = true;
      await this.#io.close();
    }
  }
}
