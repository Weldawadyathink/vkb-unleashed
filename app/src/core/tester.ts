// Input-only testing. WebHID top-level collections already flatten all nested report items.
import { hex } from './bytes';
import { hidUsage, isAxisUsage } from './hidUsages';
import { HAT } from './input';
import { InputTiming } from './timing';

type Kind = 'axis' | 'button' | 'hat';
interface Field {
  kind: Kind;
  name: string;
  offset: number;
  width: number;
  low: number;
  high: number;
}
export type ReportFormat = {
  id: number;
  bits: number;
  usage: string;
  direction: 'Input' | 'Output' | 'Feature';
  fields: Field[];
  accessible: boolean;
};

const isPointer = (page: number, usage: number) => page === 1 && (usage === 1 || usage === 2 || usage === 6 || usage === 7);
function usageAt(item: HIDReportItem, i: number) {
  if (item.isRange) return Math.min((item.usageMinimum ?? 0) + i, item.usageMaximum ?? 0);
  const values = item.usages ?? [];
  return values[Math.min(i, values.length - 1)] ?? 0;
}

/** Keep offsets for padding and opaque data. Limit descriptor expansion even for malformed devices. */
export function reportFormats(collections: HIDCollectionInfo[]) {
  const formats: ReportFormat[] = [];
  for (const c of collections) {
    const page = c.usagePage ?? 0, usage = c.usage ?? 0;
    for (const direction of ['Input', 'Output', 'Feature'] as const) {
      const reports = direction === 'Input' ? c.inputReports : direction === 'Output' ? c.outputReports : c.featureReports;
      for (const report of reports ?? []) {
        const format: ReportFormat = { id: report.reportId ?? 0, bits: 0, direction,
          usage: hidUsage(page, usage), fields: [], accessible: direction === 'Input' &&
            ((page === 1 && [4, 5, 8].includes(usage)) || page === 2 || page >= 0xff00) };
        for (const item of report.items ?? []) {
          const width = item.reportSize ?? 0, count = item.reportCount ?? 0, offset = format.bits;
          if (!Number.isInteger(width) || width < 1 || !Number.isInteger(count) || count < 1 ||
            width * count + offset > 8192) { format.accessible = false; break; }
          format.bits += width * count;
          if (!format.accessible || item.isConstant || item.isBufferedBytes) continue;
          const low = item.logicalMinimum ?? 0, high = item.logicalMaximum ?? (width === 1 ? 1 : 0);
          for (let i = 0; i < count; i++) {
            const packed = usageAt(item, i), group = packed >>> 16, code = packed & 0xffff;
            if (isPointer(group, code) || group === 7 || group === 12) { format.accessible = false; break; }
            if (width > 32 || item.isArray || high <= low || format.fields.length >= 512) continue;
            let kind: Kind;
            if (group === 9) kind = 'button';
            else if (group === 1 && code === 0x39) kind = 'hat';
            else if (isAxisUsage(group, code)) kind = 'axis';
            else continue;
            format.fields.push({ kind, name: hidUsage(group, code), width, offset: offset + i * width, low, high });
          }
        }
        formats.push(format);
        if (formats.length >= 768) return formats;
      }
    }
  }
  return formats;
}

export function fieldValue(bytes: Uint8Array, field: Pick<Field, 'offset' | 'width' | 'low'>) {
  const { offset, width } = field;
  if (width < 1 || width > 32 || offset < 0 || offset + width > bytes.length * 8) return undefined;
  let value = 0;
  if (width === 1) value = (bytes[offset >> 3] >> (offset & 7)) & 1;
  else if (width <= 16) {
    const at = offset >> 3;
    const word = bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
    value = (word >>> (offset & 7)) & ((1 << width) - 1);
  } else {
    const at = offset >> 3;
    for (let n = at; n * 8 < offset + width; n++) value += bytes[n] * 2 ** ((n - at) * 8);
    value = Math.floor(value / (2 ** (offset & 7))) % (2 ** width);
  }
  return field.low < 0 && value >= 2 ** (width - 1) ? value - 2 ** width : value;
}

export function hatName(value: number, min: number, max: number) {
  return value < min || value > max ? 'Centre' : max - min === 7 || max - min === 3 ?
    HAT[(value - min) * (max - min === 3 ? 2 : 1)] : String(value);
}

const SERIES = 610;
const HISTORY = 256;
export const MAX_RECORDS = 10000;

class Axis {
  min = Infinity;
  max = -Infinity;
  value = 0;
  count = 0;
  mean = 0;
  squared = 0;
  last = -Infinity;
  constructor(readonly name: string, readonly low: number, readonly high: number, readonly label = name) {}
  push(v: number, time: number) {
    if (!Number.isFinite(v)) return;
    this.last = time;
    this.value = v;
    this.min = Math.min(v, this.min); this.max = Math.max(v, this.max);
    const delta = v - this.mean;
    this.mean += delta / ++this.count;
    this.squared += delta * (v - this.mean);
  }
  fraction(v = this.value) { return Math.max(0, Math.min(1, (v - this.low) / (this.high - this.low))); }
}
export interface ControlGroup {
  id: number;
  name: string;
  axes: number[];
  buttons: number[];
  hats: number[];
}
function controlGroup(id: number, name: string): ControlGroup {
  return { id, name, axes: [], buttons: [], hats: [] };
}
interface Button { name: string; label: string; level: number; held: boolean; hits: number; since: number; duration?: number }
type Change = { seq: number; time: number; label: string; change: string; duration?: number };
type Source = { buttons: ArrayLike<Pick<GamepadButton, 'value' | 'pressed'>>; axes: ArrayLike<number> };
type Reader = { field: Field; write: (n: number, t: number) => void } | PackedButtons;
type PackedButtons = { at: number; entries: { mask: number; button: Button }[] };
type Packet = { bytes: Uint8Array; count: number; time: number };

export class Tester {
  readonly axes: Axis[] = [];
  readonly buttons: Button[] = [];
  readonly hats: string[] = [];
  readonly hatNames: string[] = [];
  readonly groups: ControlGroup[] = [];
  omitted = 0;
  readonly packets = new Map<number, Packet>();
  readonly timing = new Map<number, InputTiming>();
  private timingActive = true;
  private readonly layouts = new Map<number, { length: number; readers: Reader[] }>();
  private readonly events: Change[] = [];
  private readonly times = new Float64Array(SERIES);
  private readonly series = new Float32Array(SERIES * 32);
  private samples = 0;
  private changes = 0;
  private start = 0;
  /** Time in the caller's performance clock, shared by simultaneous readers. */
  get firstSample() { return this.start; }
  get eventCount() { return this.changes; }
  private lastRate?: number;
  private windowCount = 0;
  readonly recording: string[] = [];
  readonly pressed: string[] = [];
  capturing = false;
  frames = 0;
  rejected = 0;
  last = 0;
  rate = 0;

  constructor(readonly source: 'USB' | 'Gamepad', formats: ReportFormat[] = [], gamepad?: Source) {
    if (gamepad) {
      const group = controlGroup(-1, 'Gamepad');
      for (let i = 0; i < Math.min(gamepad.axes.length, 32); i++) {
        group.axes.push(i);
        this.axes.push(new Axis('Axis ' + (i + 1), -1, 1));
      }
      for (let i = 0; i < Math.min(gamepad.buttons.length, 256); i++) {
        group.buttons.push(i);
        this.addButton('Button ' + (i + 1));
      }
      this.omitted = gamepad.axes.length - group.axes.length + gamepad.buttons.length - group.buttons.length;
      this.groups.push(group);
    }
    // An input ID shared by separate collections cannot identify the sender.
    const counts = new Map<number, number>();
    for (const f of formats) if (f.direction === 'Input') counts.set(f.id, (counts.get(f.id) ?? 0) + 1);
    const inputs = formats.filter(f => f.accessible && f.direction === 'Input' && counts.get(f.id) === 1);
    const multiple = inputs.filter(f => f.fields.length).length > 1;
    for (const f of inputs) {
      const id = '0x' + f.id.toString(16).toUpperCase().padStart(2, '0');
      const group = controlGroup(f.id, 'Report ' + id + ' · ' + f.usage);
      const suffix = multiple ? ' · ' + id : '';
      const names = new Map<string, number>();
      const readers: Reader[] = [];
      for (const field of f.fields) {
        const number = (names.get(field.name) ?? 0) + 1;
        names.set(field.name, number);
        const label = field.name + (number === 1 ? '' : ' #' + number);
        if (field.kind === 'axis' && this.axes.length < 32) {
          const axis = new Axis(label + suffix, field.low, field.high, label);
          group.axes.push(this.axes.length);
          this.axes.push(axis);
          readers.push({ field, write: (n, time) => axis.push(n, time) });
        } else if (field.kind === 'button' && this.buttons.length < 512) {
          group.buttons.push(this.buttons.length);
          const button = this.addButton(label + suffix, label);
          // A 128-button joystick usually changes zero or one bit per report.
          // Check each packed byte once and visit only the buttons that changed.
          if (field.width === 1 && field.low === 0 && field.high === 1) {
            const at = field.offset >> 3;
            const prior = readers.at(-1);
            const entry = { mask: 1 << (field.offset & 7), button };
            if (prior && 'at' in prior && prior.at === at) prior.entries.push(entry);
            else readers.push({ at, entries: [entry] });
          } else {
            readers.push({ field, write: (n, time) => this.button(button, n > field.low, (n - field.low) / (field.high - field.low), time) });
          }
        } else if (field.kind === 'hat' && this.hats.length < 16) {
          const name = 'Hat ' + (group.hats.length + 1) + suffix;
          this.hatNames.push(name);
          const index = this.hats.push('—') - 1;
          group.hats.push(index);
          readers.push({ field, write: (n, time) => {
            const value = hatName(n, field.low, field.high);
            if (value !== this.hats[index] && (this.hats[index] !== '—' || value !== 'Centre'))
              this.event(time, name, value);
            this.hats[index] = value;
          } });
        } else this.omitted++;
      }
      if (readers.length) this.groups.push(group);
      this.layouts.set(f.id, { length: Math.ceil(f.bits / 8), readers });
    }
  }
  private addButton(name: string, label = name) {
    const button = { name, label: label.replace(/^Button /, ''), held: false, hits: 0, level: 0, since: 0 };
    this.buttons.push(button);
    return button;
  }
  private event(time: number, label: string, change: string, duration?: number) {
    const seq = ++this.changes;
    this.events[(seq - 1) % HISTORY] = { seq, time: time - this.start, label, change, duration };
  }
  private button(button: Button, held: boolean, level: number, time: number) {
    button.level = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
    if (held === button.held) return;
    button.held = held;
    if (held) { button.since = time; button.hits++; button.duration = undefined; }
    else button.duration = time - button.since;
    this.event(time, button.name, held ? 'Press' : 'Release', button.duration);
  }
  /** Don't turn a user pause or a suspended window into a spurious gap. */
  measure(active: boolean) {
    this.timingActive = active;
    this.lastRate = undefined;
    this.rate = this.windowCount = 0;
    for (const stream of this.timing.values()) stream.interrupt();
  }
  private tick(time: number, id: number) {
    if (!this.frames++) this.start = time;
    this.last = time;
    if (!this.timingActive) return;
    let stream = this.timing.get(id);
    if (!stream) { stream = new InputTiming(); this.timing.set(id, stream); }
    stream.push(time);
    if (this.lastRate === undefined) { this.lastRate = time; return; }
    this.windowCount++;
    if (time - this.lastRate >= 500) {
      this.rate = Math.round(this.windowCount * 1000 / (time - this.lastRate));
      this.lastRate = time; this.windowCount = 0;
    }
  }
  private sample(time: number) {
    if (this.samples && time - this.times[(this.samples - 1) % SERIES] < 1000 / 60 - 0.1) return;
    const at = this.samples++ % SERIES;
    this.times[at] = time;
    for (let i = 0; i < this.axes.length; i++) {
      const axis = this.axes[i];
      // Other virtual controllers may continue when this report stops.
      this.series[at * 32 + i] = time - axis.last <= 160 ? axis.fraction() : NaN;
    }
  }
  private record(time: number, id: string, payload: string) {
    this.recording.push([(time - this.start).toFixed(3), id, payload].join(','));
    if (this.recording.length >= MAX_RECORDS) this.capturing = false;
  }
  usb(id: number, data: Uint8Array, time: number) {
    const plan = this.layouts.get(id);
    if (!plan) return;
    if (data.length < plan.length || !data.length || data.length > 1024) { this.rejected++; return; }
    this.tick(time, id);
    let packet = this.packets.get(id);
    for (const reader of plan.readers) {
      if ('field' in reader) {
        const value = fieldValue(data, reader.field);
        if (value !== undefined) reader.write(value, time);
        continue;
      }
      const { at, entries } = reader;
      const changed = (packet?.bytes[at] ?? 0) ^ data[at];
      if (!changed) continue;
      for (const { mask, button } of entries) {
        if (!(changed & mask)) continue;
        const held = !!(data[at] & mask);
        this.button(button, held, +held, time);
      }
    }
    if (!packet || packet.bytes.length !== data.length) {
      packet = { bytes: data.slice(), time, count: packet?.count ?? 0 };
      this.packets.set(id, packet);
    } else packet.bytes.set(data);
    packet.count++; packet.time = time;
    this.sample(time);
    if (this.capturing) this.record(time, String(id), hex(data));
  }
  gamepad(pad: Source, time: number) {
    this.tick(time, -1);
    for (let i = 0; i < this.axes.length; i++) this.axes[i].push(pad.axes[i], time);
    for (let i = 0; i < this.buttons.length; i++) {
      const button = pad.buttons[i];
      if (button) this.button(this.buttons[i], button.pressed, button.value, time);
    }
    this.sample(time);
    if (this.capturing) {
      this.pressed.push(this.buttons.map(b => b.held ? '1' : '0').join(''));
      this.record(time, 'Gamepad', this.axes.map(a => a.value).join(' ') + ',' +
        this.buttons.map(b => b.level).join(' '));
    }
  }
  startCapture() {
    this.recording.length = 0;
    this.pressed.length = 0;
    this.capturing = true;
  }
  recent(limit = HISTORY) {
    return Array.from({ length: Math.min(limit, this.events.length) }, (_, i) => this.events[(this.changes - 1 - i) % HISTORY]);
  }
  trace(ms: number, x: number, y: number, visit: (age: number, a: number, b: number) => void) {
    for (let n = Math.max(0, this.samples - SERIES); n < this.samples; n++) {
      const at = n % SERIES, age = this.last - this.times[at];
      if (age > ms) continue;
      const a = this.series[at * 32 + x], b = this.series[at * 32 + y];
      if (Number.isFinite(a) && Number.isFinite(b)) visit(age, a, b);
    }
  }
  csv() {
    return [this.source === 'USB' ? 'time_ms,report_id,hex_data' : 'time_ms,source,axes,button_levels',
      ...this.recording].join('\r\n');
  }
}
