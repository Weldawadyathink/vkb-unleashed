// The input plane is independent of feature transfers. Collect edges on every packet and
// sample only the plotted curves. Rendering may fall behind without losing short button taps.
import type { ExtraReport } from './extraOutputs';
import { hex } from './bytes';
import { HID_USAGES, logicalAxisBase } from './schema';
import { fieldValue, HAT, hatDirection, hatName, type Field, type ReportFormat } from './hidFields';
export { HAT } from './hidFields';
export function axisInfo(b: Uint8Array, index: number) {
  const at = logicalAxisBase(index);
  return {
    enabled: !!(b[at] & 16), visible: !!(b[at] & 32), centred: !!(b[at] & 128),
    name: HID_USAGES[b[at + 1] & 15] ?? 'Axis ' + (index + 1),
    max: (1 << (b[at + 2] & 15)) - 1 || 4095,
    sensor: b[at] & 15,
  };
}

export const u16 = (b: Uint8Array, at: number) => b[at] | b[at + 1] << 8;
const i16 = (b: Uint8Array, at: number) => (u16(b, at) << 16) >> 16;

function bits(data: Uint8Array, offset: number, size = 16) {
  const on = new Set<number>();
  for (let i = 0; i < size; i++) {
    let byte = data[offset + i];
    while (byte) {
      const n = 31 - Math.clz32(byte & -byte);
      on.add(i * 8 + n + 1);
      byte &= byte - 1;
    }
  }
  return on;
}
export function parseAfter(data: Uint8Array) {
  if (data.length < 16) throw new Error('Incomplete virtual button map.');
  return bits(data, 0);
}

/** The button table never displays axis values. Ignore axis noise there, while
 * still feeding every contact transition to the monitor between UI frames. */
export function sameEditorReport(id: number, previous: Uint8Array | undefined, data: Uint8Array, buttonsOnly: boolean) {
  if (!previous || previous.length !== data.length) return false;
  for (let i = buttonsOnly && id === 1 ? 16 : 0; i < data.length; i++) if (previous[i] !== data[i]) return false;
  return true;
}

/** The active onboard profile is independent of the read/write slot selector. */
export function reportedSlot(data: Uint8Array) {
  if (data.length !== 63 || data[46] !== 0xa5) return;
  const slot = data[45] & 15;
  if (slot < 8) return slot;
}

export function parseInput(data: Uint8Array, reports: number, after: Uint8Array | null = null) {
  if (data.length < 32) throw new Error('Incomplete joystick report.');
  const tail = data.length >= 63 && data[0x2e] === 0xa5;
  const shifts = tail ? data[0x2c] : 0;
  const subShifts = Array.from({ length: 6 }, (_, i) => i + 1).filter(i => shifts & (2 << i));
  if (tail && data[0x2d] & 128) subShifts.push(7);
  return {
    reports, tail, activeSlot: reportedSlot(data), axes: Array.from({ length: 8 }, (_, i) => u16(data, i * 2)),
    buttons: bits(data, 16),
    hats: [32, 34, 36, 38].map(at => data.length > at ? Math.min(8, data[at] & 15) : 8),
    lines: tail ? bits(data, 0x2f) : new Set<number>(),
    shift1: !!(shifts & 1), shift2: !!(shifts & 2), subShifts,
    after: after && after.length >= 16 ? parseAfter(after) : null,
    logical: after && after.length >= 32 ? bits(after, 16) : null,
    booleans: after && after.length >= 48 ? bits(after, 32, 4) : null,
    switches: after && after.length >= 50 ? [after[48] & 15, after[48] >> 4, after[49] & 15, after[49] >> 4] : null,
  };
}

/** Both MaRS levels and module error percentages reserve zero for a missing sample. */
export const errorLevel = (value: number) => value ? value - 1 : null;

export function serviceReport(data: Uint8Array) {
  switch (data[0]) {
    case 5:
      if (data.length < 25) return;
      return {
        type: 'bus' as const, sensors: Array.from(data.subarray(1, 9), errorLevel),
        modules: Array.from(data.subarray(17, 25), errorLevel),
      };
    case 0x13:
      if (data.length < 3 || data[2] > 30 || data.length < data[2] * 2 + 3) return;
      return { type: 'encoders' as const, sequence: data[1], values: Array.from({ length: data[2] }, (_, i) => u16(data, 3 + i * 2)) };
    case 0x37:
      if (data.length < 17) return;
      return { type: 'sensors' as const, values: Array.from({ length: 8 }, (_, i) => Math.max(-8192, Math.min(8191, i16(data, 1 + i * 2)))) };
  }
}

export function inspectValue(bytes: Uint8Array, offset: number, size: number, signed: boolean, little: boolean) {
  if (![1, 2, 4].includes(size) || offset < 0 || !Number.isInteger(offset) || offset + size > bytes.length) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (size === 1) return signed ? view.getInt8(offset) : view.getUint8(offset);
  if (size === 2) return signed ? view.getInt16(offset, little) : view.getUint16(offset, little);
  return signed ? view.getInt32(offset, little) : view.getUint32(offset, little);
}

export interface Packet { id: number; bytes: Uint8Array; time: number }
export interface InputEvent { n: number; time: number; control: number; type: 'button' | 'physical' | 'virtual' | 'logical' | 'hat'; value: number }
type Service = NonNullable<ReturnType<typeof serviceReport>>;
export const CAPTURE_LIMIT = 20000;
const TRACE_SAMPLES = 600;
const EVENT_LIMIT = 256;
const neutral = new Uint8Array(63);
for (let i = 32; i < 40; i += 2) neutral[i] = 8;

const primaryIndices = [0, 1, 2, 3, 4, 5, 6, 7];

/** A trace point must come from one complete report. Each joystick has its
 * own clock, sample count and statistics, even when IDs arrive interleaved. */
export class AxisHistory {
  readonly indices: readonly number[];
  count = 0;
  lastTime = 0;
  readonly latest = new Uint16Array(8);
  private readonly pending = new Uint16Array(8);
  readonly min = new Uint16Array(8).fill(65535);
  readonly max = new Uint16Array(8);
  readonly mean = new Float64Array(8);
  readonly squared = new Float64Array(8);
  private readonly trace = new Uint16Array(8 * TRACE_SAMPLES);
  private sampled = -Infinity;
  private traceCount = 0;
  private readonly times = new Float64Array(TRACE_SAMPLES);

  private readonly extra?: ExtraReport;
  constructor(extra?: ExtraReport) {
    this.extra = extra;
    this.indices = extra ? extra.axes.map(a => a.index) : primaryIndices;
  }

  accept(data: Uint8Array, time: number) {
    if (this.extra) {
      if (data.length !== this.extra.bytes) return false;
      for (let i = 0; i < this.indices.length; i++) {
        const { field } = this.extra.axes[i];
        const v = fieldValue(data, field);
        if (v === undefined || v < field.low || v > field.high) return false;
        this.pending[i] = v;
      }
    }
    this.count++;
    this.lastTime = time;
    const sample = time - this.sampled >= 1000 / 60;
    const index = this.traceCount % TRACE_SAMPLES;
    for (let i = 0; i < this.indices.length; i++) {
      const v = this.latest[i] = this.extra ? this.pending[i] : u16(data, 2 * i);
      if (v < this.min[i]) this.min[i] = v;
      if (v > this.max[i]) this.max[i] = v;
      const delta = v - this.mean[i];
      this.mean[i] += delta / this.count;
      this.squared[i] += delta * (v - this.mean[i]);
      if (sample) this.trace[index * 8 + i] = v;
    }
    if (sample) {
      this.times[index] = time;
      this.traceCount++;
      this.sampled = time;
    }
    return true;
  }

  traceOver(ms: number, visit: (t: number, data: Uint16Array, offset: number) => void) {
    for (let i = Math.max(this.traceCount - TRACE_SAMPLES, 0); i < this.traceCount; i++) {
      const n = i % TRACE_SAMPLES;
      const age = this.lastTime - this.times[n];
      if (age <= ms) visit(age, this.trace, n * 8);
    }
  }
}

/** One monitor per subscription. No activity while an editor with no live controls is open. */
export class ReportMonitor {
  reports = 0;
  rejected = 0;
  readonly primary = new AxisHistory();
  readonly additional = new Map<number, AxisHistory>();
  get joystickCount() { return this.primary.count; }
  firstTime = 0;
  lastTime = 0;
  readonly presses = new Uint32Array(128);
  readonly physicalPresses = new Uint32Array(128);
  /** Transitions observed after the initial sample. Bit 0 = on, bit 1 = off. */
  readonly contactEdges = new Uint8Array(128);
  contactRevision = 0;
  /** Most recent rising edge after the first physical sample (which can include resting contacts). */
  lastPress?: InputEvent;
  private hasPhysical = false;
  readonly events: InputEvent[] = [];
  private serial = 0;
  readonly packets = new Map<number, Packet & { count: number }>();
  readonly service: { [T in Service['type']]?: Extract<Service, { type: T }> } = {};
  recording = false;
  readonly capture: Packet[] = [];
  private readonly prev = new Uint8Array(64);
  private readonly hats = new Int32Array(4).fill(8);
  private missingHats = 0;
  private readonly hatFields: (Field | undefined)[] = new Array(4);

  constructor(formats?: ReportFormat[], extra?: ReadonlyMap<number, ExtraReport>) {
    if (extra) for (const [id, report] of extra) this.additional.set(id, new AxisHistory(report));
    // The editor's NJoy32 report uses four two-byte slots. Leave arbitrary
    // HID layouts to the standalone tester. Never read into the status tail.
    const primary = formats?.filter(f => f.id === 1 && f.direction === 'Input');
    if (primary?.length !== 1 || !primary[0].accessible) return;
    for (const f of primary[0].fields) {
      const slot = (f.offset - 256) / 16;
      if (f.kind !== 'hat' || !Number.isInteger(slot) || slot < 0 || slot >= 4 || f.width > 16) continue;
      const limit = 2 ** (f.width - (f.low < 0 ? 1 : 0));
      if (f.low < -limit || f.high >= limit) continue;
      this.hatFields[slot] = f;
      this.hats[slot] = f.high + 1;
    }
  }

  hatLabel(index: number, value: number) {
    const f = this.hatFields[index];
    return f ? hatName(value, f.low, f.high, f.angle) : HAT[value];
  }

  private readonly joystick = neutral.slice();
  private after: Uint8Array | null = null;
  private rateAt = 0;
  private rateCount = 0;
  rate = 0;

  private event(time: number, type: InputEvent['type'], control: number, value: number) {
    const at = this.serial % EVENT_LIMIT;
    const event = { n: ++this.serial, time, control, type, value };
    this.events[at] = event;
    if (this.hasPhysical && type === 'physical' && value) this.lastPress = event;
  }

  recent(count = EVENT_LIMIT) {
    const n = Math.min(count, this.events.length);
    return Array.from({ length: n }, (_, i) => this.events[(this.serial - i - 1) % EVENT_LIMIT]);
  }

  private changes(data: Uint8Array, offset: number, start: number, type: InputEvent['type'], time: number) {
    for (let i = 0; i < 16; i++) {
      const value = data[offset + i];
      let changed = value ^ this.prev[start + i];
      this.prev[start + i] = value;
      while (changed) {
        const bit = changed & -changed, n = i * 8 + 31 - Math.clz32(bit);
        const down = !!(value & bit);
        if (type === 'button' && down) this.presses[n]++;
        if (type === 'physical') {
          if (down) this.physicalPresses[n]++;
          const edge = down ? 1 : 2;
          if (this.hasPhysical && !(this.contactEdges[n] & edge)) {
            this.contactEdges[n] |= edge;
            this.contactRevision++;
          }
        }
        this.event(time, type, n + 1, +down);
        changed &= changed - 1;
      }
    }
  }

  accept(id: number, data: Uint8Array, time = performance.now()) {
    if (!Number.isInteger(id) || id < 0 || id > 255 || !data.length || data.length > 1024 ||
      (id === 1 && data.length < 32) || (id === 12 && data.length < 16)) { this.rejected++; return; }
    if (!this.reports) this.firstTime = this.rateAt = time;
    this.reports++;
    this.lastTime = time;
    this.rateCount++;
    if (time - this.rateAt >= 500) {
      this.rate = Math.round(this.rateCount * 1000 / (time - this.rateAt));
      this.rateAt = time;
      this.rateCount = 0;
    }
    const recent = this.packets.get(id);
    if (recent && recent.bytes.length === data.length) {
      recent.bytes.set(data);
      recent.time = time;
      recent.count++;
    } else this.packets.set(id, { bytes: data.slice(), time, id, count: (recent?.count ?? 0) + 1 });
    if (this.recording) {
      this.capture.push({ id, bytes: data.slice(), time });
      if (this.capture.length >= CAPTURE_LIMIT) this.recording = false;
    }
    if (id === 8) {
      const service = serviceReport(data);
      if (service?.type === 'bus') this.service.bus = service;
      if (service?.type === 'sensors') this.service.sensors = service;
      if (service?.type === 'encoders') this.service.encoders = service;
    }
    if (id === 12) {
      this.changes(data, 0, 32, 'virtual', time);
      if (data.length >= 32) this.changes(data, 16, 48, 'logical', time);
      this.after = this.packets.get(12)!.bytes;
    }
    if (id !== 1) {
      // Preserve raw packets in the report view and CSV for troubleshooting.
      if (this.additional.get(id)?.accept(data, time) === false) this.rejected++;
      return;
    }
    if (data.length < 63) this.joystick.set(neutral);
    this.joystick.set(data.subarray(0, 63));
    this.changes(data, 16, 0, 'button', time);
    if (data.length >= 63 && data[46] === 0xa5) {
      this.changes(data, 47, 16, 'physical', time);
      this.hasPhysical = true;
    }
    this.missingHats = 0;
    for (let i = 0; i < 4; i++) {
      const field = this.hatFields[i];
      if (!field && 32 + 2 * i >= data.length) continue;
      let next = Math.min(data[32 + 2 * i] & 15, 8);
      if (field) {
        const raw = fieldValue(data, field);
        if (raw === undefined) { this.missingHats |= 1 << i; continue; }
        next = raw >= field.low && raw <= field.high ? raw : field.high + 1;
      }
      if (this.hats[i] !== next) this.event(time, 'hat', i + 1, next);
      this.hats[i] = next;
    }
    this.primary.accept(data, time);
  }

  startCapture() { this.capture.length = 0; this.recording = true; }
  csv() {
    return ['time_ms,report_id,length,hex_data', ...this.capture.map(item =>
      [(item.time - this.capture[0].time).toFixed(3), item.id, item.bytes.length, hex(item.bytes)].join(','))].join('\r\n');
  }
  snapshot() {
    const parsed = parseInput(this.joystick, this.reports, this.after);
    const hatLabels = parsed.hats.map((value, i) => {
      const f = this.hatFields[i];
      if (!f) return HAT[value];
      if (!this.joystickCount || this.missingHats & (1 << i)) { parsed.hats[i] = 8; return '—'; }
      parsed.hats[i] = hatDirection(this.hats[i], f.low, f.high, f.angle);
      return this.hatLabel(i, this.hats[i]);
    });
    return { ...parsed, hatLabels, monitor: this };
  }
}
export type LiveState = ReturnType<ReportMonitor['snapshot']>;
