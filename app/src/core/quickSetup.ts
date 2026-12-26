import { partner, slots } from './axes';
import { axisCount } from './block';
import type { OutputRange } from './deadzones';
import { axisInfo } from './input';
import { logicalAxisBase } from './schema';
import { flag, setting, verified } from './settings';

/** Only the three Wizzo output fields. A linked low value holds a slot
 * number, and uncentred axes have two separate end deadzones. */
export function quickAxes(b: Uint8Array) {
  const count = axisCount(b);
  return slots.slice(0, count).filter(n => axisInfo(b, n).enabled).map(n => {
    const info = axisInfo(b, n), at = logicalAxisBase(n), link = partner(b, n);
    const limits = { scale: 0.1, max: 25, ...verified, commitOnBlur: true };
    return {
      n, info, link,
      linked: link !== null && link < count && partner(b, link) === null && axisInfo(b, link).enabled,
      invert: flag('Invert', at, 6, verified),
      low: link === null ? setting(info.centred ? 'Centre (%)' : 'Low end (%)', at + 3, 0, 8, limits) : undefined,
      high: setting(info.centred ? 'Ends (%)' : 'High end (%)', at + 4, 0, 8, limits),
    };
  });
}

/** Snapshot normalized device output. Use the live profile for scaling even
 * when the draft changes enabled axes, precision, sources or direction. */
export function quickTravel(original: Uint8Array, range: OutputRange) {
  return slots.slice(0, axisCount(original)).map(i => {
    const bounds = range.percent(original, i);
    if (!bounds) return;
    return { ...bounds, value: 100 * range.latest[i] / axisInfo(original, i).max,
      ...(i >= 8 ? { report: range.source[i], raw: range.latest[i] } : {}) };
  });
}

export function movedAxes(travel: ReturnType<typeof quickTravel>) {
  return travel.flatMap((axis, n) => axis && axis.high - axis.low >= 5 ? [{ n, span: axis.high - axis.low }] : [])
    .sort((a, b) => b.span - a.span);
}
