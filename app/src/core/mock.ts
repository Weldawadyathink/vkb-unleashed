import { BUS_INPUT, BUS_SHIFTS, checkBusFrame } from './busFrames';
import { checkLinkFrame } from './link';
// An in-memory stick that speaks the real protocol, for tests and for demo mode.
// It reproduces the behaviours observed on hardware: the stale reply after READ_CPUID,
// the CRC-16 check, the device-owned header, the acknowledged-but-ignored RAM target,
// and the restart after an accepted write.
import { crc16, fromHex, rc4 } from './bytes';
import { BLOCK_SIZE, withFixedCrc } from './block';
import { CPUID_KEY, FRAME, Transport } from './protocol';
import { LED_EVENTS_AT, logicalAxisBase, logicalEntry, physicalAxisBase, physicalEntry, curveBase } from './schema';
import { rowSends } from './chart';
import { brakeLines, brakePairs, brakePreview, type BrakePair } from './pedals';
import { physicalOwner } from './physical';
import type { DemoKey } from './demoCatalog';
import { BANK_SIZE, emptyBank, legacyMacroProfile } from './macros';
import { axisInfo } from './input';
import { allSensors, calibrationAxes, calibrationSelection, shortFrame, type Short } from './commands';
import { composeSections } from './sections';

/** A plausible near-default Gladiator EVO configuration. Synthetic: no unit's calibration. */
export function demoBlock(): Uint8Array {
  const b = new Uint8Array(BLOCK_SIZE);
  b.set(fromHex('ffff11ff 00000000 0c22c459 ff000000 00000000 32323200 02004200 00800100 00000041'));
  b.set(fromHex('822cc67f a00a867f'), 0x34);                                   // two POV records
  const logical = ['b0000c1e0a000000', 'b1010c1e0a000000', 'b2050b640a000000', 'b3020b001e000000',
    'b4030c6464000000', 'b5040c6464000000', '86060c6464000000', '87070b0000000000'];
  logical.forEach((r, i) => b.set(fromHex(r), logicalAxisBase(i)));
  const physical = ['97c96428', '93c96428', '97c96480', 'aae8c800', 'abe8c808', 'abe8c808', '9ac86408', '9ac86408'];
  const calib = ['b4b40000', 'b4b40000', 'b4b40000', '96960000', 'b0900000', 'b0900000', 'ffff0000', 'ffff0000'];
  physical.forEach((r, i) => b.set(fromHex(r + calib[i]), physicalAxisBase(i)));
  for (let i = 8; i < 16; i++) {
    b.set([0x80 + i, i, 12, 0, 0, 0, 0, 0], logicalAxisBase(i));
    b.set(fromHex('9ac8c808ffff0000'), physicalAxisBase(i));
  }
  for (let c = 0; c < 8; c++) b.fill(0x80, curveBase(c), curveBase(c) + 10);
  b.set(fromHex('3a424a515961697078 80'), curveBase(4));
  b.set(fromHex('3a424a515961697078 80'), curveBase(5));
  b.fill(0xff, 0x10c, 0x30c);                                                 // both button tables: unused
  b.set(fromHex('63000000'), physicalEntry(0));                               // base encoder
  for (const l of [8, 9, 10, 11, 13, 14, 15, 20, 21, 22, 23, 24, 25, 26, 27, 32, 33, 34, 35, 40]) b.set([0xff, 0x7f], physicalEntry(l));
  b.set(fromHex('2ee4'), physicalEntry(12));
  b.set(fromHex('3a00 3800 3b00 3900'), physicalEntry(16));                   // hat: down, up, left, right
  for (let l = 28; l < 32; l++) b.set([0x80 | l, l], physicalEntry(l));
  for (let l = 36; l < 40; l++) b.set([0x7f, 0xff], physicalEntry(l));
  // which joystick button each wired line sends, as a Gladiator EVO leaves the factory (line: button)
  const sends: Record<number, number> = { 1: 23, 2: 24, 3: 25, 4: 26, 5: 29, 6: 27, 7: 28, 9: 2, 10: 1, 11: 5, 12: 3, 14: 10, 15: 15, 16: 4,
    21: 8, 22: 6, 23: 9, 24: 7, 25: 13, 26: 11, 27: 14, 28: 12, 29: 18, 30: 16, 31: 19, 32: 17, 33: 20, 34: 30, 35: 21, 36: 22 };
  for (const [line, button] of Object.entries(sends)) b.set([0x80 | (button - 1), 0xff], logicalEntry(+line - 1));
  b.set(fromHex('000200020002000200020002'), 0x30c);
  b.set(fromHex('0b11488442 80a000 81a14445'), 0x330);                         // external device 0: SCG grip
  b.set(fromHex('0c40404040404040'), 0x3b0);
  b.set(fromHex('c00604010000 5801040100 0a 40010c040100 02 00041e010b c00a500d0000'), LED_EVENTS_AT);
  b.set([0x68], 0x5e0); b[0x603] = 0x7f; b[0x607] = 0x7f;
  b.fill(0xff, 0x900, 0xa00);
  return withFixedCrc(b);
}

export interface MockOptions {
  block?: Uint8Array;
  stock?: Uint8Array;
  unitId?: number;
  model?: DemoKey;
  inserts?: Uint8Array;
  scg?: Uint8Array;
  labels?: Map<number, string>;
  /** Called when the stick "restarts"; the transport then fails until `restartMs` has passed. */
  onRestart?: () => void;
  restartMs?: number;
}

export class MockStick implements Transport {
  readonly pace = 0;
  flash: Uint8Array;
  readonly token = fromHex('112233445566778857363220a1b2c3d4');
  private out: Uint8Array[] = [];
  private lastTransfer = new Uint8Array(120);
  private afterCpuid = false;
  private write: { cmd: number; size: number; crc: number; data: Uint8Array; got: number } | null = null;
  private downUntil = 0;
  writes = 0;
  macroWrites = 0;
  readonly linkCapable = true;
  readonly linked = new Uint8Array(16);
  linkReports = 0;
  busReports = 0;
  busShifts = 0;
  demoShifts = 0;
  lastBus?: Uint8Array;
  async sendBus(frame: Uint8Array) {
    this.alive();
    checkBusFrame(frame);
    if (frame[1] === BUS_SHIFTS) this.busShifts = frame[2] | frame[3] << 8;
    else { this.busReports++; this.lastBus = frame.slice(); }
  }

  async sendLink(frame: Uint8Array) {
    this.alive();
    checkLinkFrame(frame);
    this.linked.set(frame.subarray(20, 36)); this.linkReports++;
    this.report();
  }
  macros: Uint8Array<ArrayBuffer>;
  readonly axes = new Array<number>(8).fill(0);
  readonly held = new Set<number>();
  private listeners = new Set<(reportId: number, data: Uint8Array) => void>();
  private timer?: ReturnType<typeof setInterval>;
  private pedals?: { profile: Uint8Array; pair?: BrakePair; lines: number[] };
  bus = false;
  readonly commands: { name: Short; arg: number }[] = [];
  readonly lamps = new Map<number, Uint8Array>();
  readonly slots = new Map<number, Uint8Array>();
  slot = 0;
  activeSlot = 0;
  startupSlot = 0;
  sectionMask = 255;
  calibrationMask = 255;
  calibrating = false;

  constructor(private opts: MockOptions = {}) {
    this.token[3] ^= opts.unitId ?? 0;
    this.flash = withFixedCrc(opts.block ?? opts.stock ?? demoBlock());
    this.macros = emptyBank(legacyMacroProfile(this.flash));
    this.calibrationMask = allSensors(this.flash);
    this.resetAxes();
  }

  resetAxes() {
    const profile = this.slots.get(this.activeSlot) ?? this.flash;
    this.axes.forEach((_, i) => { this.axes[i] = axisInfo(profile, i).centred ? 0.5 : 0; });
  }

  get model() { return this.opts.model ?? 'gladiator'; }
  get labels() { return this.opts.labels; }
  get inputListeners() { return this.listeners.size; }

  onInput(listener: (reportId: number, data: Uint8Array) => void) {
    this.listeners.add(listener);
    if (!this.timer) this.timer = setInterval(() => this.report(), 100);
    this.report();
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) { clearInterval(this.timer); this.timer = undefined; }
    };
  }

  /** Two consecutive input reports. Keep any other held contacts and modifiers. */
  tap(line: number) {
    if (!Number.isInteger(line) || line < 1 || line > 128 || this.held.has(line)) return;
    this.held.add(line);
    try { this.report(); }
    finally { this.held.delete(line); this.report(); }
  }

  /** Synthetic contacts and simple shift/button mappings, never an emulation of firmware timing. */
  report() {
    if (!this.listeners.size || Date.now() < this.downUntil) return;
    const profile = this.slots.get(this.activeSlot) ?? this.flash;
    const input = new Uint8Array(63), layers = new Uint8Array(63), sensors = new Uint8Array(63);
    sensors[0] = 0x37;
    // Demonstrate split braking using the virtual button sent by T-Link.
    if (this.model === 'rudder' && this.pedals?.profile !== profile) {
      const pair = brakePairs(profile)[0];
      this.pedals = { profile, pair, lines: pair ? brakeLines(profile, pair.drive) : [] };
    }
    const pair = this.pedals?.pair;
    const brake = pair && brakePreview(pair, this.axes[pair.yaw] * 2 - 1, this.pedals!.lines.some(line =>
      this.held.has(line) || !!(this.linked[(line - 1) >> 3] & (1 << ((line - 1) & 7)))));
    for (let n = 0; n < 8; n++) {
      const info = axisInfo(profile, n);
      let value = this.axes[n];
      if (pair && brake) {
        if (n === pair.minus) value = brake.minus;
        if (n === pair.plus) value = brake.plus;
        if (n === pair.drive) value = brake.drive;
      }
      const v = Math.round((info.enabled ? value : 0) * info.max);
      input[n * 2] = v;
      input[n * 2 + 1] = v >> 8;
      const raw = Math.round(this.axes[n] * 16383 - 8192);
      sensors[1 + n * 2] = raw;
      sensors[2 + n * 2] = raw >> 8;
    }
    for (const i of [32, 34, 36, 38]) input[i] = 8;
    input[44] = (this.demoShifts & 3) | (this.demoShifts >> 6 & 252);
    input[45] = this.demoShifts >> 7 & 128 | this.activeSlot;
    input[46] = 0xa5;
    const set = (b: Uint8Array, offset: number, n: number) => {
      if (n > 0 && n <= 128) b[offset + ((n - 1) >> 3)] |= 1 << ((n - 1) & 7);
    };
    for (const l of this.held) {
      set(input, 47, l);
      const b = profile[physicalEntry(l - 1)];
      if (b >> 3 === 9 && physicalOwner(profile, l - 1) === l - 1) input[44] |= b & 3;
    }
    for (const l of this.held) {
      const out = rowSends(profile, l, input[44] & 1 ? 1 : input[44] & 2 ? 2 : 0);
      if (out.text === 'nothing' || out.trimAxis || out.scroll) continue;
      set(layers, 0, out.via); set(layers, 16, out.via);
      if (out.hat) input[32 + 2 * (out.hat.n - 1)] = ['up', 'up-right', 'right', 'down-right', 'down', 'down-left', 'left', 'up-left'].indexOf(out.hat.dir);
      for (const button of out.buttons ?? []) set(input, 16, button);
    }
    for (let i = 0; i < 16; i++) layers[i] |= this.linked[i];
    for (const l of this.listeners) {
      l(1, input); l(12, layers); l(8, sensors);
      if (profile[0x13] & 32) {
        // A synthetic bus payload for routing exercises. It never reaches real hardware.
        const data = new Uint8Array(63);
        data[0] = 5; data.set(input.subarray(0, 4), 1); data[5] = input[16];
        l(BUS_INPUT, data);
      }
      if (this.bus) {
        const status = new Uint8Array(63);
        status.set([5, 1, 1, 1, 1]); status[17] = 1;
        l(8, status);
      }
    }
  }

  private alive() {
    if (Date.now() < this.downUntil) throw new Error('The stick is restarting.');
  }

  private reply(cmd: number, addr: number, payload: Uint8Array) {
    const total = new Uint8Array(8 + payload.length);
    total.set([0x5a, cmd, payload.length & 0xff, payload.length >> 8, addr & 0xff, addr >> 8, crc16(payload) & 0xff, crc16(payload) >> 8]);
    total.set(payload, 8);
    this.out = [];
    for (let i = 0; i < total.length; i += FRAME) {
      const f = new Uint8Array(FRAME);
      f.set(total.subarray(i, i + FRAME));
      this.out.push(f);
    }
  }

  private status(word: number) {
    const f = new Uint8Array(FRAME);
    f.set([word & 0xff, (word >>> 8) & 0xff, (word >>> 16) & 0xff, word >>> 24]);
    this.out = [f];
  }

  private short(data: Uint8Array) {
    const names: Record<number, Short> = { 0: 'restart', 1: 'defaults', 2: 'start', 3: 'finish', 4: 'cancel',
      17: 'sensorLevels', 20: 'sections', 21: 'axes', 22: 'statistics', 23: 'profile', 25: 'units', 59: 'enterBoot', 85: 'confirmBoot' };
    const extended = data[1] === 0x15;
    const name = extended ? 'axes' : names[data[2]], arg = extended ? data[2] | (data[3] << 8) : data[3];
    const expected = name === 'axes' ? calibrationSelection(this.flash, this.token, arg) : shortFrame(this.token, name, arg);
    if (!expected || expected.some((v, i) => data[i] !== v)) throw new Error('Invalid command frame.');
    this.commands.push({ name, arg });
    this.out = [];
    this.afterCpuid = false;
    if (name === 'sensorLevels') {
      const f = new Uint8Array(FRAME);
      f.set([0x5a, 0xa5, 0x88, 1, 1, 1, 1]);
      this.out = [f];
    }
    if (name === 'statistics') { this.status(0x0516a55a); this.bus = true; this.report(); }
    if (name === 'profile') {
      const n = arg & 7;
      if (arg < 8) this.slot = n;
      else if (!n || this.slots.has(n)) {
        this.activeSlot = n;
        if (arg >= 0xa0) this.startupSlot = n;
        this.report();
      }
    }
    if (name === 'sections') { this.sectionMask = arg; this.status(((arg ^ 255) << 16) | 0xa55a); }
    if (name === 'units' && arg === 0x30) {
      const f = new Uint8Array(FRAME);
      f.set([0x5a, 0x19]);
      f.set(this.flash.subarray(0x330, 0x330 + FRAME - 4), 4);
      this.out = [f];
    } else if (name === 'units' && arg >= 0x20) {
      const f = new Uint8Array(FRAME);
      f.set([0x5a, 0x19, 1, 0]);
      const config = arg === 0x21 ? this.opts.inserts : arg === 0x20 ? this.opts.scg : undefined;
      f.set(config ?? [0x34, 0x12, 24], 12);
      this.out = [f];
    }
    if (name === 'axes') this.calibrationMask = arg;
    if (name === 'start') this.calibrating = true;
    if (name === 'cancel') { this.calibrating = false; this.calibrationMask = allSensors(this.flash); }
    if (name === 'finish' && this.calibrating) {
      for (let n = 0; n < calibrationAxes(this.flash); n++) if (this.calibrationMask & (1 << n)) {
        const at = physicalAxisBase(n) + 4;
        if (this.flash[at] !== 255) this.flash[at] ^= 1;
      }
      this.flash = withFixedCrc(this.flash);
    }
    if (name === 'defaults') {
      if (!arg || (arg & 1)) {
        const b = this.opts.stock?.slice() ?? demoBlock().slice(0, this.flash.length); b.set(this.flash.subarray(0, 10));
        this.flash = withFixedCrc(b);
      }
      for (const index of this.slots.keys()) if (!arg || (arg & (1 << index))) this.slots.delete(index);
      if (!arg) this.macros = emptyBank(legacyMacroProfile(this.flash));
    }
    if (name === 'restart' || name === 'defaults' || name === 'finish' || (name === 'units' && arg === 16))
      this.restart();
  }

  async send(data: Uint8Array): Promise<void> {
    this.alive();
    if (this.write) {                                   // continuation of a long write
      const w = this.write;
      const n = Math.min(FRAME, w.size - w.got);
      w.data.set(data.subarray(0, n), w.got);
      w.got += n;
      if (w.got >= w.size) this.finishWrite();
      return;
    }
    if (data[0] !== 0xa5) return;
    const cmd = data[1], size = data[2] | (data[3] << 8), addr = data[4] | (data[5] << 8);
    if (cmd === 0x0a) {
      if (data.length !== FRAME || !data[6] || data[6] > 30) throw new Error('Invalid light test.');
      for (let i = 7; i < 7 + data[6] * 4; i += 4) this.lamps.set(data[i], data.slice(i + 1, i + 4));
      return;
    }
    if (cmd === 0x5a || cmd === 0x15) return this.short(data);
    if ((cmd & 0xc0) === 0xc0) {
      if (this.afterCpuid) {                            // the quirk: the next request gets a stale frame
        this.afterCpuid = false;
        const f = new Uint8Array(FRAME);
        f.set([0x5a, 0x4b, 0x78, 0, 0, 0, 0x29, 0x0f]);
        this.out = [f];
        return;
      }
      const c = cmd & 0x3f;
      if (c === 0x0b) {
        const payload = new Uint8Array(this.lastTransfer.subarray(0, 0x78));
        payload.set(rc4(this.token, CPUID_KEY), 0x58);
        this.reply(cmd, addr, payload);
        this.afterCpuid = true;
      } else if (c === 2 || c === 3) {
        const stored = this.slot ? this.slots.get(this.slot) ?? new Uint8Array(this.flash.length) : this.flash;
        const payload = rc4(stored.subarray(0, size), this.token.subarray(0, 15));
        this.lastTransfer = new Uint8Array(this.flash.subarray(0, 120));
        this.reply(cmd, addr, payload);
      } else if (c === 6 && addr === 0 && size === BANK_SIZE) {
        this.reply(cmd, addr, rc4(this.macros, this.token.subarray(0, 15)));
      } else if (c === 0x19) {
        const units = new Uint8Array(0x50);
        units.set([2, 0x43, 0, 3, 3, 2], 8);
        this.reply(cmd, addr, units);
      }
    } else if (cmd & 0x80) {
      const first = Math.min(FRAME - 8, size);
      this.write = { cmd: cmd & 0x7f, size, crc: data[6] | (data[7] << 8), data: new Uint8Array(size), got: first };
      this.write.data.set(data.subarray(8, 8 + first));
      if (first >= size) this.finishWrite();
    }
  }

  private finishWrite() {
    const w = this.write!;
    this.write = null;
    if (crc16(w.data) !== w.crc) return this.status(0x22222222);
    if (w.cmd === 7 && w.size === BANK_SIZE) {
      this.macros.set(rc4(w.data, this.token.subarray(0, 15)));
      this.macroWrites++;
      return; // Separate bank. No status reply or reboot.
    }
    if (w.cmd === 0x24 && w.size === this.flash.length) {
      const plain = rc4(w.data, this.token.subarray(0, 15));
      plain.set(this.flash.subarray(0, 4));               // the stick keeps its own marker and type id
      if (this.slot) this.slots.set(this.slot, withFixedCrc(plain));
      else if (this.sectionMask !== 255) this.flash = composeSections(this.flash, plain, this.sectionMask);
      else this.flash = withFixedCrc(plain);              // and computes its own CRC
      this.writes++;
    }
    this.status(0x0088a55a);                              // 0x25 (RAM) is acknowledged and ignored
    this.restart();
  }

  private restart() {
    this.lamps.clear(); this.linked.fill(0);
    this.calibrating = false; this.calibrationMask = allSensors(this.flash);
    if (!this.slots.has(this.startupSlot)) this.startupSlot = 0;
    this.activeSlot = this.startupSlot;
    this.slot = 0; this.bus = false; this.sectionMask = 255;
    const ms = this.opts.restartMs ?? 0;
    setTimeout(() => {
      this.downUntil = Date.now() + ms;
      this.out = [];
      this.afterCpuid = false;
      this.opts.onRestart?.();
    }, ms > 0 ? 300 : 0);
  }

  async receive(): Promise<Uint8Array> {
    this.alive();
    return this.out.shift() ?? new Uint8Array(FRAME);
  }

  async close(): Promise<void> {
    clearInterval(this.timer); this.timer = undefined;
    this.listeners.clear(); this.held.clear();
  }
}
