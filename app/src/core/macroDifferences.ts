import { legacyTimeAt } from './legacyTimes';
import { hex } from './bytes';
import type { FieldDifference } from './fieldDifferences';
import { bankForWrite, columns, enabled, macroOptions, macros, stepAt, stepInfo, TIME_SETS, timeAt, timing } from './macros';

type Difference = FieldDifference & { area: string };
const on = (value: boolean) => value ? 'On' : 'Off';
const byte = (value: number) => '0x' + value.toString(16).padStart(2, '0').toUpperCase();

function stepLabel(b: Uint8Array, row: number, col: number) {
  const { label, kind, at } = stepInfo(b, row, col);
  const v = (b[at + 1] + 1) & 255;
  if (kind === 'hat') return label + ' · Controller ' + (1 + (v >> 3 & 7));
  if (kind === 'mouse') {
    if (v & 128) return label + ' · Speed ' + (1 + (v & 7)) + ' · ' + (100 * (1 + (v >> 4 & 3))) + ' ms';
    if ((v & 7) === 6) return label + ' ' + (1 + (v >> 3 & 7));
  }
  if (kind === 'void' && !(b[at + 1] & 127)) return label + ' · Timing set';
  return label;
}

/** Surface every changed setting, including two encodings with the same
 * visible value. Device-owned bits are left out of the comparison. */
export function macroDifferences(before: Uint8Array, draft: Uint8Array, legacy = false) {
  const { payload: after, preserved } = bankForWrite(before, draft, legacy);
  const rows: Difference[] = [];
  const firstEnable = enabled(after, legacy) && !enabled(before, legacy);
  if (enabled(before, legacy) !== enabled(after, legacy))
    rows.push({ area: 'Macro bank', label: 'Enabled', from: on(enabled(before, legacy)), to: on(enabled(after, legacy)) });
  for (let set = 0; set < TIME_SETS; set++) {
    const at = timeAt(set);
    const prev = timing(before, set, legacy), now = timing(after, set, legacy);
    if (legacy) {
      const code = legacyTimeAt(set);
      if (before[code] !== after[code]) rows.push({ area: 'Timing set ' + (set + 1), label: 'Press / release',
        from: prev.press + ' / ' + prev.release + ' ms', to: now.press + ' / ' + now.release + ' ms' });
      continue;
    }
    for (const [i, label, a, b] of [[0, 'Press', prev.press, now.press], [1, 'Release', prev.release, now.release]] as const) {
      const old = before[at + i], next = after[at + i];
      if (old === next) continue;
      rows.push({ area: 'Timing set ' + (set + 1), label, from: a + ' ms' + (a === b ? ' · ' + byte(old) : ''),
        to: b + ' ms' + (a === b ? ' · ' + byte(next) : '') });
    }
  }
  const activating: Difference[] = [];
  for (const row of macros) {
    const area = 'Macro ' + (row + 1);
    const from = macroOptions(before, row), to = macroOptions(after, row);
    if (from.set !== to.set)
      rows.push({ area, label: 'Timing set', from: String(from.set + 1), to: String(to.set + 1) });
    if (from.next !== to.next)
      rows.push({ area, label: 'Continue to next row', from: on(from.next), to: on(to.next) });
    for (const col of columns) {
      const at = stepAt(row, col);
      const label = 'Step ' + (col + 1);
      if (before[at] === after[at] && before[at + 1] === after[at + 1]) {
        if (firstEnable && (after[at] !== 255 || after[at + 1] !== 255))
          activating.push({ area, label, from: 'Inactive', to: stepLabel(after, row, col) });
        continue;
      }
      const old = stepLabel(before, row, col), next = stepLabel(after, row, col);
      const details = (b: Uint8Array) => old === next ? ' · ' + hex(b.subarray(at, at + 2)) : '';
      rows.push({ area, label, from: old + details(before), to: next + details(after) });
    }
    if (firstEnable && to.next && from.next)
      activating.push({ area, label: 'Continue to next row', from: 'Inactive', to: 'On' });
  }
  return { rows, activating, preserved, after };
}
