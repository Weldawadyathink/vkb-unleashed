import { NG_PAIR } from './block';
import { matchAxes, type ExtraReport } from './extraOutputs';
import { fieldValue, reportFormats } from './hidFields';
import { reportedSlot } from './input';
import type { Transport } from './protocol';
import { ngAxis, ngUsageIndex, ngUsageLabel, ngUsages } from './v20';

export function ngAxisReports(original: Uint8Array, layout?: Transport['inputLayout']) {
  const none = new Map<number, ExtraReport>();
  if (original.length !== NG_PAIR || layout?.vendorId !== 0x231d || !layout.collections) return none;
  const count = original[0x1e] >> 3 & 7;
  if (count > 3) return none;
  const axes = [];
  for (let index = 0; index < 32; index++) {
    const at = ngAxis(index), name = ngUsages[ngUsageIndex(original, index)], bits = original[at + 2] & 15;
    if (original[at] & 32 && name) axes.push({ index, name, max: bits >= 8 ? (1 << bits) - 1 : 0 });
  }
  const formats = reportFormats(layout.collections);
  const primary = formats.find(f => f.id === 1 && f.direction === 'Input');
  // Only marked report 1 identifies the live profile. Its first 16 bytes
  // carry axes. Never map a vendor tail or button word as a V20 axis.
  if (primary?.bits !== 63 * 8) return none;
  const devices = matchAxes(axes, formats, count, true);
  const first = devices.get(1);
  if (first) {
    first.axes = first.axes.filter(({ field: f }) => f.offset + f.width <= 128);
    if (!first.axes.length) devices.delete(1);
  }
  return devices;
}

function unmatchedOutputs(original: Uint8Array, reports: Map<number, ExtraReport>) {
  const matched = new Set<number>();
  for (const report of reports.values()) for (const axis of report.axes) matched.add(axis.index);
  const enabled = Array.from({ length: 32 }, (_, i) => i).filter(i => original[ngAxis(i)] & 32);
  return enabled.filter(i => !matched.has(i)).map(index => {
    const usage = ngUsageIndex(original, index), resolution = original[ngAxis(index) + 2] & 15;
    const other = enabled.find(i => i !== index && ngUsageIndex(original, i) === usage);
    const reason = !ngUsages[usage] ? 'Unknown HID usage' :
      resolution < 8 ? 'Resolution outside 8–15 bits' :
      other !== undefined ? 'Shares a name with output ' + (other + 1) :
      'No unique matching USB field with range 0–' + ((1 << resolution) - 1);
    return { index, name: ngUsages[usage] ?? ngUsageLabel(usage), reason };
  });
}

const staleAfter = 1500;

/** Match every sample to the stored profile. A change of running slot
 * clears all ranges immediately, even between two animation frames. */
export class NgTravel {
  readonly reports: ReturnType<typeof ngAxisReports>;
  readonly unmatched: ReturnType<typeof unmatchedOutputs>;
  readonly latest = new Uint16Array(32);
  readonly low = new Uint16Array(32).fill(65535);
  readonly high = new Uint16Array(32);
  readonly times = new Float64Array(32).fill(-Infinity);
  current?: number;
  private markedAt = -Infinity;
  private readonly slot: number;

  constructor(original: Uint8Array, layout: Transport['inputLayout'], slot: number) {
    if (original.length !== NG_PAIR || !Number.isInteger(slot) || slot < 0 || slot > 7)
      throw new Error('Choose a stored V20 profile and a slot from 0 to 7.');
    this.reports = ngAxisReports(original, layout);
    this.unmatched = unmatchedOutputs(original, this.reports);
    this.slot = slot;
  }

  clear() {
    this.times.fill(-Infinity);
    this.low.fill(65535);
    this.high.fill(0);
  }

  expire(now: number) {
    if (this.current === undefined || now - this.markedAt <= staleAfter) return false;
    this.current = undefined;
    this.clear();
    return true;
  }

  sample(id: number, bytes: Uint8Array, now = performance.now()) {
    let changed = this.expire(now);
    if (id === 1) {
      const current = reportedSlot(bytes);
      if (current !== this.current) {
        this.clear();
        this.current = current;
        changed = true;
      }
      this.markedAt = now;
    }
    if (this.current !== this.slot) return changed;
    const report = this.reports.get(id);
    if (!report || report.bytes !== bytes.length) return changed;
    for (const { index, field } of report.axes) {
      const value = fieldValue(bytes, field);
      if (value === undefined || value < field.low || value > field.high) continue;
      if (value !== this.latest[index] || now - this.times[index] > staleAfter) changed = true;
      this.times[index] = now;
      this.latest[index] = value;
      this.low[index] = Math.min(this.low[index], value);
      this.high[index] = Math.max(this.high[index], value);
    }
    return changed;
  }

  snapshot(now: number) {
    const axes = [];
    if (this.current === this.slot) for (const [id, report] of this.reports) {
      for (const { index, field } of report.axes) {
        const waiting = this.times[index] === -Infinity;
        axes.push({ id, index, raw: waiting ? undefined : this.latest[index],
          paused: !waiting && now - this.times[index] > staleAfter,
          low: waiting ? 0 : 100 * this.low[index] / field.high,
          high: waiting ? 0 : 100 * this.high[index] / field.high,
          value: waiting ? 0 : 100 * this.latest[index] / field.high });
      }
    }
    return { current: this.current, axes: axes.sort((a, b) => a.index - b.index) };
  }
}
