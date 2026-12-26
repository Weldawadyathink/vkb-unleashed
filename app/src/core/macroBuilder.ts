import { columns, isUsed, MACRO_COUNT, macroOptions, macros, POINTS, setOptions, stepAt, stepInfo, timing, validTiming, validateBank } from './macros';
import { maxMacro, outputOf, shortcutAt } from './outputs';
import { logicalEntry } from './schema';
import { boundedIndex } from './settings';

export interface Stroke {
  usage: number;
  modifiers: number;
  /** Additional delay after the normal press and release. */
  pause: number;
}

/** Each nonzero pause needs a separate 7C action. Use the closest supported duration. */
export function roundPause(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) throw new Error('Expected a nonnegative delay.');
  if (ms <= 1250) return Math.round(ms / 10) * 10;
  if (ms < 1275) return 1250;
  return Math.min(12500, Math.round(ms / 100) * 100);
}

export function countSteps(strokes: readonly Stroke[]) {
  return strokes.reduce((n, s) => n + (s.pause ? 2 : 1), 0);
}

/** Look at incoming calls and logical line assignments even when the referenced row is blank. */
export function macroUsage(b: Uint8Array, profile?: Uint8Array) {
  validateBank(b);
  const rows = macros.map(i => ({ occupied: isUsed(b, i), callers: new Set<number>(), lines: [] as number[] }));
  for (const i of macros) {
    if (i + 1 < rows.length && macroOptions(b, i).next) rows[i + 1].callers.add(i);
    for (const col of columns) {
      const { target } = stepInfo(b, i, col);
      if (target !== null) rows[target]?.callers.add(i);
    }
  }
  if (profile) for (let i = 0; i < 128; i++) {
    if (outputOf(profile, i) !== 'macro') continue;
    const row = ((profile[logicalEntry(i) + 1] + 1) & 127) - 1;
    rows[row]?.lines.push(i + 1);
  }
  return rows.slice(0, profile ? maxMacro(profile) : MACRO_COUNT);
}

export type MacroUsage = ReturnType<typeof macroUsage>;

export function emptyRange(usage: MacroUsage, rows: number) {
  if (!Number.isInteger(rows) || rows < 1) return -1;
  let free = 0;
  for (const [i, slot] of usage.entries()) {
    free = slot.occupied || slot.callers.size || slot.lines.length ? 0 : free + 1;
    if (free === rows) return i + 1 - rows;
  }
  return -1;
}

export function impact(usage: MacroUsage, first: number, count: number) {
  const conflicts: string[] = [];
  for (const [offset, slot] of usage.slice(first, first + count).entries()) {
    const callers = [...slot.callers].filter(row => row < first || row >= first + count).map(i => i + 1);
    const reasons = [slot.occupied && 'replaces existing steps or options', callers.length && 'called by macro ' + callers.join(', '),
      slot.lines.length && 'assigned to line ' + slot.lines.join(', ')].filter(Boolean);
    if (reasons.length) conflicts.push('Macro ' + (first + offset + 1) + ' · ' + reasons.join(' · '));
  }
  return conflicts;
}

export function composeShortcuts(b: Uint8Array, profile: Uint8Array | undefined, first: number, set: number, strokes: readonly Stroke[]) {
  const next = validateBank(b).slice();
  const limit = profile ? maxMacro(profile) : MACRO_COUNT;
  boundedIndex(first, limit);
  const { press, release } = timing(b, set);
  const steps = countSteps(strokes);
  if (!steps) throw new Error('Add at least one shortcut.');
  const count = Math.ceil(steps / POINTS);
  if (first + count > limit) throw new Error('This sequence would extend beyond macro ' + limit + '. Choose an earlier start.');
  if (!validTiming(b, set))
    throw new Error('Choose a timing set with valid press and release times.');
  const at = stepAt(first, 0);
  next.fill(255, at, at + count * 8);
  for (let i = 0; i < count; i++) setOptions(next, first + i, set, i + 1 < count);
  const extended = !profile || !!(profile[0x10] & 128);
  let cursor = at, duration = 0;
  for (const { usage, modifiers, pause } of strokes) {
    shortcutAt(next, cursor, usage, modifiers, extended);
    cursor += 2;
    duration += press + release;
    if (pause !== roundPause(pause)) throw new Error('Choose a supported pause from 0 to 12,500 ms.');
    if (pause) {
      next.set([0x7c, pause > 1250 ? 128 | (pause / 100) : pause / 10], cursor);
      cursor += 2;
      duration += pause;
    }
  }
  return { block: next, duration, count, steps };
}
