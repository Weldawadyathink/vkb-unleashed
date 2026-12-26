import { exactLegacyCode, setLegacyCode } from './legacyTimes';
import { macroUsage } from './macroBuilder';
import {
  columns, isUsed, MACRO_COUNT, macroOptions, macroProblems, macros, setOptions, stepAt, stepInfo,
  TIME_SETS, timeAt, timing, validTiming, validateBank,
} from './macros';
import { maxMacro } from './outputs';
import { boundedIndex } from './settings';

export function endOfChain(b: Uint8Array, row: number) {
  boundedIndex(row, MACRO_COUNT);
  while (row + 1 < MACRO_COUNT && macroOptions(b, row).next) row++;
  return row;
}

function pair(b: Uint8Array, set: number, legacy: boolean) {
  const t = timing(b, set, legacy);
  return t.press + '/' + t.release;
}

export function copyMacros(b: Uint8Array, first: number, last: number, legacy = false) {
  validateBank(b, legacy);
  boundedIndex(first, MACRO_COUNT); boundedIndex(last, MACRO_COUNT);
  if (last < first) throw new Error('The last macro must follow the first.');
  const sets = new Map<number, { bytes?: Uint8Array; key: string; press: number; release: number }>();
  const rows = macros.slice(first, last + 1).map(row => {
    const { set, next } = macroOptions(b, row);
    const used = isUsed(b, row);
    if (used) {
      if (!validTiming(b, set, legacy)) throw new Error('Review timing set ' + (set + 1) + ' before copying.');
      const start = timeAt(set);
      sets.set(set, { key: pair(b, set, legacy), ...timing(b, set, legacy), bytes: legacy ? undefined : b.slice(start, start + 2) });
    }
    const at = stepAt(row, 0);
    const calls = columns.map(col => stepInfo(b, row, col, legacy).target);
    return { bytes: b.slice(at, at + 8), calls, set, next, used };
  });
  return { first, last, rows, sets };
}

export type MacroCopy = ReturnType<typeof copyMacros>;

/**
 * Reserve equal press/release pairs first. Then allocate missing times in
 * unreferenced sets so a paste cannot retime any other sequence in the bank.
 */
function planTiming(out: Uint8Array, copy: MacroCopy, dest: number, keepTimes: boolean, legacy: boolean) {
  const numbers = Array.from({ length: TIME_SETS }, (_, i) => i);
  const protectedSets = new Set<number>(), mapping = new Map<number, number>(), changed: number[] = [];
  const end = dest + copy.rows.length;
  for (const i of macros) if ((i < dest || i >= end) && isUsed(out, i)) protectedSets.add(macroOptions(out, i).set);
  for (const [set, value] of copy.sets) {
    const match = !keepTimes || pair(out, set, legacy) === value.key ? set :
      numbers.find(i => validTiming(out, i, legacy) && pair(out, i, legacy) === value.key);
    if (match !== undefined) { mapping.set(set, match); protectedSets.add(match); }
  }
  for (const [set, value] of copy.sets) {
    if (mapping.has(set)) continue;
    const reused = changed.find(i => pair(out, i, legacy) === value.key);
    const free = reused ?? (!protectedSets.has(set) ? set : numbers.find(i => !protectedSets.has(i)));
    if (free === undefined)
      throw new Error('No unused timing set can hold these durations. Clear a set or use the destination timings.');
    if (reused === undefined) {
      if (legacy) setLegacyCode(out, free, exactLegacyCode(value.press, value.release));
      else if (value.bytes) out.set(value.bytes, timeAt(free));
      else {
        if (value.press % 10 || value.release % 10)
          throw new Error('These legacy durations need fractions of a 10 ms tick. Use the destination timings or convert the source first.');
        out.set([value.press / 10 | 128, value.release / 10 | 128], timeAt(free));
      }
      changed.push(free);
    }
    mapping.set(set, free); protectedSets.add(free);
  }
  return { mapping, changed };
}

export function pasteMacros(b: Uint8Array, copy: MacroCopy, dest: number, keepTimes = true, profile?: Uint8Array, legacy = false) {
  const total = profile ? maxMacro(profile) : MACRO_COUNT;
  boundedIndex(dest, total);
  const end = dest + copy.rows.length - 1;
  if (end >= total) throw new Error('The destination runs beyond macro ' + total + '.');
  const out = validateBank(b, legacy).slice();
  const usage = macroUsage(b, profile);
  const { mapping, changed } = planTiming(out, copy, dest, keepTimes, legacy);
  const lines = new Set<number>(), callers = new Set<number>(), outside = new Set<number>();
  const occupied: number[] = [];
  let relocated = 0;
  copy.rows.forEach(({ bytes, set, next, calls, used }, i) => {
    const row = dest + i, info = usage[row];
    if (info.occupied) occupied.push(row + 1);
    for (const n of info.lines) lines.add(n);
    for (const n of info.callers) if (n < dest || n > end) callers.add(n + 1);
    out.set(bytes, stepAt(row, 0));
    setOptions(out, row, used ? mapping.get(set) ?? set : 0, row !== end && next);
    for (const [col, target] of calls.entries()) {
      if (target === null) continue;
      if (target < 0 || target >= total) throw new Error('A copied step calls an unavailable macro.');
      if (target < copy.first || target > copy.last) { outside.add(target + 1); continue; }
      if (dest === copy.first) continue;
      const at = stepAt(row, col) + 1;
      out[at] = (out[at] & 128) | (dest + target - copy.first);
      relocated++;
    }
  });
  const issues = macroProblems(out, profile, legacy);
  if (issues.errors.length) {
    const previous = new Set(macroProblems(b, profile, legacy).errors);
    const issue = issues.errors.find(e => !previous.has(e));
    if (issue) throw new Error(issue);
  }
  return { next: out, occupied, lines: [...lines], callers: [...callers], outside: [...outside],
    changed, mapping, relocated, truncated: copy.rows.at(-1)!.next, issues };
}
