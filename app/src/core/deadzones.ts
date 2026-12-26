import { partner, slots } from './axes';
import { axisCount } from './block';
import { axisInfo, u16 } from './input';
import { logicalAxisBase } from './schema';
import { boundedIndex, validateValue } from './settings';

export type Tuning = { relative: boolean; centre?: number; ends?: number };

/** Wizzo changes both extremes together. Follow the actual centre flag, not a fixed stick layout.
 * Keep all arithmetic in tenths, including adjustments shared by several axes. */
export function deadzonePlan(block: Uint8Array, selected: ReadonlySet<number>, tuning: Tuning) {
  const count = axisCount(block), { centre, ends, relative } = tuning;
  for (const value of [centre, ends]) if (value !== undefined)
    validateValue({ min: relative ? -25 : 0, max: 25, step: 0.1 }, value);
  for (const i of selected) {
    boundedIndex(i, count);
    if (!axisInfo(block, i).enabled) throw new Error('Choose enabled outputs only.');
  }
  const changes: { offset: number; value: number }[] = [];
  const adjust = (offset: number, by: number | undefined) => {
    const old = block[offset];
    if (by === undefined || (by === 0 && relative)) return old;
    const value = Math.max(0, Math.min(250, (relative ? old : 0) + Math.round(by * 10)));
    if (value !== old) changes.push({ offset, value });
    return value;
  };
  const rows = slots.slice(0, count).filter(i => axisInfo(block, i).enabled).map(i => {
    const at = logicalAxisBase(i), axis = axisInfo(block, i), linked = partner(block, i);
    const apply = selected.has(i);
    const low = adjust(at + 3, !apply || linked !== null ? undefined : axis.centred ? centre : ends);
    const high = adjust(at + 4, apply ? ends : undefined);
    return { i, axis, linked, beforeLow: block[at + 3], beforeHigh: block[at + 4], low, high };
  });
  return { rows, changes };
}

/** An optional stationary test. Do not miss a short excursion between display refreshes. */
export class OutputRange {
  readonly latest = new Uint16Array(8);
  readonly low = new Uint16Array(8).fill(65535);
  readonly high = new Uint16Array(8);
  count = 0;
  sample(id: number, data: Uint8Array) {
    if (id !== 1 || data.length < 32) return false;
    let changed = !this.count;
    for (let i = 0; i < 8; i++) {
      const n = u16(data, i * 2);
      if (this.latest[i] !== n) changed = true;
      this.latest[i] = n;
      if (n < this.low[i]) this.low[i] = n;
      if (n > this.high[i]) this.high[i] = n;
    }
    this.count++;
    return changed;
  }
  percent(original: Uint8Array, i: number) {
    if (!this.count || !Number.isInteger(i) || i < 0 || i > 7) return;
    const { enabled, max } = axisInfo(original, i);
    if (!enabled || this.high[i] > max) return;
    return { low: 100 * this.low[i] / max, high: 100 * this.high[i] / max };
  }
}
