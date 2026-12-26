import { firmwareWord, hasButtonExtension, hatCount } from './block';
import { getBits, physicalEntry, setBits } from './schema';
import { choice, computed, flag, setting, type Setting } from './settings';

export const USTICK = 0x2e;
export const isPovOnlyAvailable = (b: Uint8Array) => hasButtonExtension(b) && firmwareWord(b) >= 0x2200;
const modes = ['Button', 'Cyclic', 'Tempo', 'Shift', 'SubShift', 'Tempo B'];

/** Bits 5–6 are reused between positions, short-press action and modifier.
 * Keep the hat and startup bits when the mode changes. */
export function miniFields(b: Uint8Array, data: number, ext: number, legacy: boolean): Setting[] {
  const fw = firmwareWord(b), mode = getBits(b, data, 2, 3);
  const fields = [setting('POV number', data, 0, 2, { max: hatCount(b), offset: 1 })];
  if (legacy) {
    fields.push(choice('Switch mode', data, 2, 3, ['Button', 'Cyclic']));
    if (mode === 1) fields.push(setting('Position count', data, 5, 2, { offset: 1 }));
    return fields;
  }
  fields.push(computed('Switch mode', d => getBits(d, data, 2, 3), (d, n) => {
    const old = getBits(d, data, 2, 3);
    if (n === old) return;
    setBits(d, data, 2, 3, n);
    if (n === 1 && fw >= 0x219f) setBits(d, data, 5, 2, 3);
    if (n === 2 || n === 5) setBits(d, data, 5, 2, old === 2 || old === 5 ? getBits(d, data, 5, 1) : 1);
    if (n === 3 || n === 4) setBits(d, data, 5, 2, 1);
  }, { choices: fw >= 0x219f ? modes : modes.map((label, i) => i === 1 ? 'Alternate latch' : label) }));
  if (mode === 1 && fw >= 0x219f) {
    fields.push(computed('Position count', d => 4 - getBits(d, data, 5, 2),
      (d, n) => setBits(d, data, 5, 2, 4 - n),
      { min: 1, max: 4, hint: 'One position toggles between axes and hat.' }));
  }
  if (mode === 2 || mode === 5) {
    fields.push(choice('Short press', data, 5, 2, ['Reset axes', 'No reset'],
      { hint: mode === 5 ? 'Tempo B also sends the assigned button.' : 'Applies to relative axes.' }));
    if (hasButtonExtension(b) && fw >= 0x2210) fields.push(setting('Position count', ext, 1, 2, { offset: 1 }));
  }
  if (mode === 3) fields.push(choice('Shift listener', data, 5, 2, ['No shift', 'SHIFT1', 'SHIFT2']));
  if (mode === 4) fields.push(choice('SubShift listener', data, 5, 2, ['SubShift 4', 'SubShift 1', 'SubShift 2', 'SubShift 3'],
    { hint: 'SubShift 4 uses stored value 0. Confirm on hardware.' }));
  if (mode <= 2 || mode === 5) fields.push(flag('Start in hat mode', data, 7));
  if (isPovOnlyAvailable(b)) fields.push(flag('POV only', ext, 0, { hint: 'Switch hats without changing axis activity.' }));
  return fields;
}

/** Contact numbers are one-based. Never read an encoder or Classic Boolean
 * continuation as a separate switch, even when a parameter happens to be 2E. */
export function miniSwitchLines(b: Uint8Array) {
  const lines: number[] = [];
  for (let i = 0; i < 128; i++) {
    const code = b[physicalEntry(i)];
    if (code === USTICK) lines.push(i + 1);
    if (code >> 3 === 4 || code >> 3 === 12) i++;
  }
  return lines;
}

export function miniSwitchWarnings(b: Uint8Array, focus?: number) {
  const lines = miniSwitchLines(b), issues: string[] = [];
  if (focus !== undefined && !lines.includes(focus)) return issues;
  if (lines.length > 2) issues.push('Use at most two mini-stick switches. Assigned lines are ' + lines.join(', ') + '.');
  for (let n = 0; n < hatCount(b); n++) {
    const same = lines.filter(l => (b[physicalEntry(l - 1) + 1] & 3) === n);
    if (same.length > 1 && (focus === undefined || same.includes(focus)))
      issues.push('Mini-stick switches on lines ' + same.join(', ') + ' use POV ' + (n + 1) + '. Assign a different POV to each switch.');
  }
  return issues;
}
