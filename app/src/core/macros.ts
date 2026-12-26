import { convertedDurations, LEGACY_ENABLE, legacyTimeAt, legacyTiming, setLegacyCode } from './legacyTimes';
import { CLASSIC_SIZE, firmwareWord, NG_PAIR } from './block';
import { extendedKeys, maxMacro, MEDIA, outputAt, outputFieldsAt, outputLabels, outputNameAt, setOutputAt, type Output } from './outputs';
import { getBits, setBits } from './schema';
import { boundedIndex, computed, flag, setting, type Setting } from './settings';

export const BANK_SIZE = 1024;
export const MACRO_COUNT = 118;
export const POINTS = 4;
export const TIME_SETS = 8;
const TIMES = 0x3b0, OPTIONS = 0x3c0, ENABLE = 0x3fc;
export const macros = Array.from({ length: MACRO_COUNT }, (_, k) => k);
export const columns = [0, 1, 2, 3];
export const stepLabels = { ...outputLabels, auto: 'Empty', void: 'Delay', macro: 'Call macro' };
export const stepAt = (row: number, col: number) => 8 * boundedIndex(row, MACRO_COUNT) + 2 * boundedIndex(col, POINTS);
export const timeAt = (set: number) => TIMES + boundedIndex(set, TIME_SETS) * 2;
export const sameBank = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export function emptyBank(legacy = false) {
  const data = new Uint8Array(BANK_SIZE).fill(255);
  if (legacy) {
    for (let i = 0; i < TIME_SETS; i++) setLegacyCode(data, i, 14); // 100 ms repeat, half released
  } else data.fill(0x8a, TIMES, OPTIONS); // 100 ms down, 100 ms up, no multiplier
  return data;
}

export function validMarker(b: Uint8Array, legacy = false) {
  const value = b[legacy ? LEGACY_ENABLE : ENABLE];
  return value === 0xff || value === 0xa5;
}

export function validateBank(b: Uint8Array, legacy?: boolean) {
  if (!(b instanceof Uint8Array) || b.length !== BANK_SIZE) throw new Error('A VKB macro bank is exactly 1,024 bytes.');
  if (legacy === false && !validMarker(b) && validMarker(b, true))
    throw new Error('Unrecognized macro bank marker. Check for the older macro format before using current timing.');
  if (legacy === undefined ? !validMarker(b) && !validMarker(b, true) : !validMarker(b, legacy))
    throw new Error('Unrecognized macro bank marker. Check the file and firmware generation.');
  return b;
}

// Retain device-owned data when importing a different bank. Earlier
// firmware stores just five timing bits per set and an earlier enable flag.
const reservedBytes = [0x3fb, 0x3fd, 0x3fe, 0x3ff];
export function bankForWrite(before: Uint8Array, draft: Uint8Array, legacy = false) {
  validateBank(before, legacy);
  const payload = validateBank(draft, legacy).slice();
  const preserved: number[] = [];
  const retain = (at: number, mask = 0xff) => {
    if (((before[at] ^ payload[at]) & mask) === 0) return;
    preserved.push(at);
    payload[at] = (before[at] & mask) | (payload[at] & ~mask);
  };
  if (legacy) {
    for (let at = LEGACY_ENABLE + 1; at < legacyTimeAt(0); at++) retain(at);
    for (let i = 0; i < TIME_SETS; i++) retain(legacyTimeAt(i), 0xe0);
    for (let at = 0x3fb; at < BANK_SIZE; at++) retain(at);
  } else for (const at of reservedBytes) retain(at);
  return { payload, preserved };
}

export const enabled = (b: Uint8Array, legacy = false) => b[legacy ? LEGACY_ENABLE : ENABLE] === 0xa5;
export const hasLegacyMarker = (b: Uint8Array) => !enabled(b) && b[TIMES] === 0xa5;
export function legacyMacroProfile(profile: Uint8Array) {
  const word = firmwareWord(profile);
  return profile.length === CLASSIC_SIZE && word >= 0x1800 && word <= 0x1986;
}
// The device initializer refuses normal controls below 1.82. Earlier
// Classic files can still use the old timing layout in the offline editor.
export const macroSupport = (profile: Uint8Array) => legacyMacroProfile(profile)
  ? firmwareWord(profile) >= 0x1820 : firmwareWord(profile) > (profile.length === NG_PAIR ? 0x1988 : 0x1986);
export function enableBank(b: Uint8Array, on: boolean, legacy = false) {
  validateBank(b, legacy);
  b[legacy ? LEGACY_ENABLE : ENABLE] = on ? 0xa5 : 0xff;
}

/** Legacy time sets share the location now used for press and release.
 * Convert only on explicit request. The first modern press byte can also be 0xA5. */
export function convertOldTimes(b: Uint8Array) {
  if (!hasLegacyMarker(validateBank(b))) throw new Error('No legacy marker found.');
  convertLegacyBank(b);
}

export function convertLegacyBank(b: Uint8Array) {
  validateBank(b, true);
  const old = b.slice(); // The new timing pairs overlap the old source bytes.
  for (let i = 0; i < TIME_SETS; i++) {
    const { press, release } = convertedDurations(old, i);
    b.set([press / 10 | 128, release / 10 | 128], timeAt(i));
  }
  b[ENABLE] = 0xff;
}

export function timing(b: Uint8Array, set: number, legacy = false) {
  if (legacy) return legacyTiming(b, set);
  const at = timeAt(set);
  const duration = (v: number) => (v & 127) * (v & 128 ? 10 : 100);
  return { press: duration(b[at]), release: duration(b[at + 1]) };
}

export function validTiming(b: Uint8Array, set: number, legacy = false) {
  if (legacy) return legacyTiming(b, set).press > 0;
  const at = timeAt(set);
  const press = b[at] & 127, release = b[at + 1] & 127;
  return press > 0 && press <= 125 && release <= 125;
}

export function timingFields(set: number): Setting[] {
  const at = timeAt(set);
  return ['Press', 'Release'].flatMap((name, i) => {
    const byte = at + i;
    return [
      setting(name + ' (ms)', byte, 0, 7, { scale: 10, min: i ? 0 : 10, max: 1250, commitOnBlur: true }),
      computed(name + ' ×10', b => (b[byte] >> 7) ^ 1, (b, value) => setBits(b, byte, 7, 1, value ^ 1), { toggle: true }),
    ];
  });
}

export function macroOptions(b: Uint8Array, row: number) {
  const nibble = getBits(b, OPTIONS, boundedIndex(row, MACRO_COUNT) * 4, 4) ^ 15;
  return { set: nibble & 7, next: !!(nibble & 8) };
}

export function setOptions(b: Uint8Array, row: number, set: number, next: boolean) {
  boundedIndex(set, TIME_SETS);
  if (row === MACRO_COUNT - 1 && next) throw new Error('There is no macro after 118.');
  setBits(b, OPTIONS, boundedIndex(row, MACRO_COUNT) * 4, 4, (set | (+next << 3)) ^ 15);
}

export function stepFields(b: Uint8Array, row: number, col: number, profile?: Uint8Array) {
  const at = stepAt(row, col);
  if (outputAt(b, at) !== 'void') return outputFieldsAt(b, at, profile);
  return [setting('Delay (ms)', at + 1, 0, 7, { scale: 10, max: 1250, commitOnBlur: true, hint: '0 uses the timing set' }),
    flag('Delay ×10', at + 1, 7)];
}

export function stepInfo(b: Uint8Array, row: number, col: number, legacy = false) {
  const at = stepAt(row, col), arg = b[at + 1];
  const kind = outputAt(b, at), { set } = macroOptions(b, row);
  const { press, release } = timing(b, set, legacy);
  const delay = kind === 'void' ? (arg & 127) * (arg & 128 ? 100 : 10) : 0;
  const target = kind === 'macro' ? ((arg + 1) & 127) - 1 : null;
  const label = kind === 'void' ? 'Delay · ' + (delay || press + release) + ' ms' : outputNameAt(b, at);
  return { kind, at, label, target, duration: kind === 'auto' ? 0 : delay || press + release };
}

export function assignStep(b: Uint8Array, row: number, col: number, kind: Output) {
  const at = stepAt(row, col);
  if (kind === 'macro' && outputAt(b, at) !== 'macro') {
    // Default to a different row, so a new macro doesn't call itself.
    setOutputAt(b, at, kind);
    b[at + 1] = (row + 1) % MACRO_COUNT;
  } else setOutputAt(b, at, kind);
}

export function clearRow(b: Uint8Array, row: number) {
  const at = stepAt(row, 0);
  b.fill(255, at, at + 8);
  setOptions(b, row, 0, false);
}

export function isUsed(b: Uint8Array, row: number) {
  const at = stepAt(row, 0), { set, next } = macroOptions(b, row);
  return next || set !== 0 || b.subarray(at, at + 8).some(v => v !== 255);
}

export function affectedRows(before: Uint8Array, after: Uint8Array) {
  return macros.filter(i => {
    const offset = stepAt(i, 0);
    if (after.subarray(offset, offset + 8).some((v, j) => before[offset + j] !== v)) return true;
    const { set, next } = macroOptions(after, i), original = macroOptions(before, i);
    if (set !== original.set || next !== original.next) return true;
    const t = timeAt(set);
    return isUsed(after, i) && (after[t] !== before[t] || after[t + 1] !== before[t + 1]);
  });
}

export type GroupEdit = { first: number; last: number } & (
  { kind: 'fill'; step: number; col: number; selected: number[] } |
  { kind: 'clear'; selected: number[] } |
  { kind: 'copy' | 'move'; destination: number }
);

/** Make group edits from a snapshot so overlapping source and target ranges work in both directions. */
export function editGroup(b: Uint8Array, op: GroupEdit) {
  const { first, last } = op;
  boundedIndex(first, MACRO_COUNT); boundedIndex(last, MACRO_COUNT);
  if (last < first) throw new Error('The last macro must follow the first.');
  if (op.kind === 'clear' || op.kind === 'fill') {
    if (!op.selected.length) throw new Error('Select at least one step.');
    const selected = new Set(op.selected.map(i => boundedIndex(i, POINTS)));
    const from = op.kind === 'fill' ? stepAt(op.step, op.col) : 0;
    const value = op.kind === 'fill' ? b.slice(from, from + 2) : [255, 255];
    for (let i = first; i <= last; i++) {
      if (op.kind === 'clear' && selected.size === POINTS) clearRow(b, i);
      else for (const col of selected) b.set(value, stepAt(i, col));
    }
    return;
  }
  const target = boundedIndex(op.destination, MACRO_COUNT);
  const end = target + last - first;
  if (end >= MACRO_COUNT) throw new Error('The destination runs beyond macro 118.');
  if (end === MACRO_COUNT - 1 && macroOptions(b, last).next) throw new Error('Macro 118 cannot continue to the next macro.');
  const source = b.slice();
  if (op.kind === 'move') for (let i = first; i <= last; i++) clearRow(b, i);
  for (let i = first; i <= last; i++) {
    const dest = target + i - first;
    const at = stepAt(i, 0), { set, next } = macroOptions(source, i);
    b.set(source.subarray(at, at + 8), stepAt(dest, 0));
    setOptions(b, dest, set, next);
  }
}

export function macroProblems(b: Uint8Array, profile?: Uint8Array, legacy = false) {
  const errors = new Set<string>(), warnings = new Set<string>();
  if (!validMarker(b, legacy)) errors.add(legacy ? 'Check the legacy macro enable marker.' : 'Convert the older macro timing format before writing.');
  const targets = macros.map(i => {
    const links: number[] = [];
    const { next, set } = macroOptions(b, i);
    const row = 'Macro ' + (i + 1);
    if (next) {
      if (i === MACRO_COUNT - 1) errors.add(row + ' cannot continue past the end of the bank.');
      else links.push(i + 1);
    }
    if (!isUsed(b, i)) return links;
    if (!validTiming(b, set, legacy))
      errors.add('Timing set ' + (set + 1) + ' needs valid press and release times.');
    for (const j of columns) {
      const { kind, at, target } = stepInfo(b, i, j, legacy);
      const detail = row + ', step ' + (j + 1);
      if (target !== null) {
        if (target < 0 || target >= MACRO_COUNT) errors.add(detail + ' calls an invalid macro.');
        else {
          links.push(target);
          if (!isUsed(b, target)) warnings.add(detail + ' points to an empty macro.');
        }
      }
      if (kind === 'system' || kind === 'audio' || kind === 'media' || kind === 'app') {
        if (b[at + 1] >= MEDIA[kind].length) errors.add(detail + ' has an unrecognized ' + kind + ' command.');
        if (profile && kind === 'system' && !(profile[0x17] & 1)) warnings.add('System actions require system controls.');
        if (profile && kind !== 'system' && !(profile[0x17] & 2)) warnings.add('Media actions require the multimedia interface.');
      }
      if (profile && target !== null && target >= maxMacro(profile))
        warnings.add(detail + ' calls a macro above the profile limit of ' + maxMacro(profile) + '.');
      const value = (b[at + 1] + 1) & 255;
      if (profile && kind === 'hat' && (value >> 6) >= (profile[0x1e] & 7))
        warnings.add(detail + ' refers to a hat that is hidden over USB.');
      if (profile && kind === 'mouse' && !(profile[profile.length === NG_PAIR ? 0x34 : 0x2a] & 3)) warnings.add('Mouse actions require a virtual mouse.');
      if (profile && kind === 'button' && ((b[at] & 127) >= profile[0x1d] || value > profile[0x1d]))
        warnings.add(detail + ' refers to a button beyond the reported count.');
      if (kind === 'unknown') errors.add(detail + ' has an unknown output. Inspect the file before writing.');
      if (profile && kind === 'key' && (profile[0x0b] & 12) !== 12) warnings.add('Keyboard actions require logical mapping and a virtual keyboard.');
      if (profile && kind === 'key' && b[at] >= 103 && !extendedKeys(profile)) warnings.add('Enable extended keys for F13–F24.');
      if (kind === 'system') warnings.add(row + ' contains system controls that can interrupt your session.');
      if (kind === 'void' && (b[at + 1] & 127) > 125) errors.add(detail + ' has an unsupported delay.');
    }
    return links;
  });
  // Three-color traversal is bounded by 118 rows, even if every point links to another row.
  const seen = new Uint8Array(MACRO_COUNT);
  function visit(i: number) {
    if (seen[i] === 2) return;
    if (seen[i] === 1) { errors.add('Circular macro chain through macro ' + (i + 1) + '.'); return; }
    seen[i] = 1;
    for (const to of targets[i]) visit(to);
    seen[i] = 2;
  }
  macros.forEach(visit);
  if (!legacy && hasLegacyMarker(b)) warnings.add('This bank may contain legacy timings. Check the eight time sets before enabling.');
  return { errors: [...errors], warnings: [...warnings] };
}

/** A bounded visual rehearsal only. Never synthesize host input from imported macros. */
export function sequence(b: Uint8Array, first: number, legacy = false) {
  const actions: { row: number; col: number; label: string; time: number; duration: number }[] = [];
  let time = 0, visits = 0, stopped = '';
  const stack = new Set<number>();
  function trace(i: number) {
    if (stopped) return;
    if (i < 0 || i >= MACRO_COUNT) { stopped = 'Invalid macro number'; return; }
    if (stack.has(i)) { stopped = 'Circular macro chain'; return; }
    if (++visits > 128) { stopped = 'Preview limited to 128 macro calls'; return; }
    stack.add(i);
    for (const col of columns) {
      if (stopped) break;
      const { label, duration, target, kind } = stepInfo(b, i, col, legacy);
      if (kind === 'auto') continue;
      if (target !== null) { trace(target); continue; }
      actions.push({ row: i, col, label, time, duration });
      time += duration;
    }
    if (macroOptions(b, i).next) trace(i + 1);
    stack.delete(i);
  }
  trace(boundedIndex(first, MACRO_COUNT));
  return { actions, time, stopped };
}
