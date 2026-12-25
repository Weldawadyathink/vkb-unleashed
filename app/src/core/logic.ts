import { firmwareWord } from './block';
import { getBits, setBits } from './schema';
import { boundedIndex, choice, computed, flag, setting, type Setting } from './settings';

export const OPERATIONS = ['Off', 'NOT / pass-through', 'AND · 2', 'OR · 2', 'XOR · 2', 'AND · 3', 'OR · 3', 'XOR · 3',
  'RS trigger', 'RT trigger', 'RST trigger', 'JK trigger', 'D trigger', 'M counter', 'Comparator 1', 'Comparator 2',
  'Modal switch', 'Axis to buttons', 'Function generator'];
export const LAYERS = ['Physical', 'Virtual', 'Logical', 'P-Alt', 'Shift', 'SubShift', 'Boolean', 'LED event'];
const limits = [128, 128, 128, 128, 2, 7, 30, 52];
const destinations = ['Physical', 'Virtual', 'Shift', 'SubShift', 'No output'];
export const LOGIC_COUNT = 30;
export const logicBase = (i: number) => 0x4f0 + boundedIndex(i, LOGIC_COUNT) * 8;
export const logicExtension = (i: number) => 0x6ba + boundedIndex(i, LOGIC_COUNT) * 4;
export const logicType = (b: Uint8Array, i: number) => getBits(b, logicBase(i) + 5, 6, 5);
export const hasPulse = (b: Uint8Array) => firmwareWord(b) >= 0x2170;
const inputCount = (op: number) => op === 1 ? 1 : [2, 3, 4, 8, 9, 12].includes(op) ? 2 : 3;

/** Follow reordered LED records in active Boolean inputs. Other functions reuse the same bytes. */
export function relinkEvents(b: Uint8Array, from: number, to: number) {
  for (let i = 0; i < LOGIC_COUNT; i++) {
    const op = logicType(b, i);
    if (!op || (op > 13 && op !== 16)) continue;
    const at = logicBase(i);
    for (let j = 0; j < inputCount(op); j++) {
      if (getBits(b, at + 4, 3 * j, 3) !== 7) continue;
      const id = b[at + j];
      if (id === from) b[at + j] = to;
      else if (id > from && id <= to) b[at + j]--;
      else if (id < from && id >= to) b[at + j]++;
    }
  }
}

export function setLogicType(b: Uint8Array, i: number, n: number) {
  if (!Number.isInteger(n) || !OPERATIONS[n]) throw new Error('Unknown Boolean function.');
  const at = logicBase(i);
  if (!logicType(b, i) && n && b.subarray(at, at + 8).every(v => v === 0)) {
    // Leave new records disconnected until explicitly routed.
    b[at + 1] = 1; b[at + 2] = 2; b[at + 3] = 255;
  }
  setBits(b, at + 5, 6, 5, n);
}

export function clearLogic(b: Uint8Array, i: number, source?: Uint8Array) {
  for (const [at, size] of [[logicBase(i), 8], [logicExtension(i), 4]]) {
    if (size === 4 && !hasPulse(b)) continue;
    if (source) b.set(source.subarray(at, at + size), at); else b.fill(0, at, at + size);
  }
}

function destination(b: Uint8Array, at: number) {
  const n = b[at + 3];
  return n === 255 ? 4 : n === 128 || n === 129 ? 2 : n >= 144 && n <= 150 ? 3 : n < 128 ? getBits(b, at + 5, 1, 1) : 5;
}

export function logicTarget(b: Uint8Array, i: number) {
  const at = logicBase(i), layer = destination(b, at), value = b[at + 3];
  if (layer === 4) return 'No output';
  if (layer === 5) return 'Stored target ' + value;
  return destinations[layer] + ' ' + (value - [0, 0, 128, 144][layer] + 1);
}

export function logicFields(b: Uint8Array, i: number) {
  const at = logicBase(i), ext = logicExtension(i), op = logicType(b, i);
  const fields: Setting[] = [], output: Setting[] = [], pulse: Setting[] = [];
  if ([14, 15, 17].includes(op)) {
    fields.push(setting('Input axis', at, 0, 5, { offset: 1, max: 16 }),
      choice('Hysteresis (%)', at, 5, 2, ['0', '0.1', '0.2', '0.5']),
      setting('First threshold (%)', at + 1, 0, 8, { max: 100 }),
      setting('Second threshold (%)', at + 2, 0, 8, { max: 100 }));
  } else if (op === 18) {
    fields.push(choice('Waveform', at + 4, 0, 3, ['Constant', 'Square', 'Sine', 'Triangle', 'Saw up', 'Saw down']),
      setting('Generator parameter 1', at, 0, 8), setting('Generator parameter 2', at + 1, 0, 8), setting('Generator parameter 3', at + 2, 0, 8));
  } else {
    const count = inputCount(op);
    for (let j = 0; j < count; j++) {
      const layer = getBits(b, at + 4, 3 * j, 3);
      fields.push(computed('Input ' + (j + 1) + ' layer', d => getBits(d, at + 4, j * 3, 3), (d, n) => {
        setBits(d, at + 4, 3 * j, 3, n);
        if (d[at + j] >= limits[n]) d[at + j] = 0;
      }, { choices: LAYERS }),
      setting('Input ' + (j + 1) + ' number', at + j, 0, 8, { offset: 1, max: limits[layer] }),
      flag('Invert input ' + (j + 1), at + 5, j + 2), flag('Edge trigger ' + (j + 1), at + 7, j));
    }
  }
  const target = destination(b, at);
  output.push(computed('Output layer', d => destination(d, at), (d, n) => {
    if (n < 2) setBits(d, at + 5, 1, 1, n);
    const line = d[at + 3] < 128 ? d[at + 3] : 0;
    d[at + 3] = [line, line, 128, 144, 255][n];
  }, { choices: destinations }));
  if (target < 4) {
    const base = [0, 0, 128, 144][target];
    output.push(setting('Output number', at + 3, 0, 8, { offset: 1 - base, min: 1, max: [128, 128, 2, 7][target] }));
  }
  output.push(flag('Invert result', at + 5, 5));
  if (op >= 1 && op < 13) output.push(setting('Consecutive outputs', at + 6, 3, 2, { offset: 1 }), flag('Invert hub', at + 6, 5));
  if (op === 13 || op === 18) output.push(setting('Modulus', at + 6, 3, 4, { offset: 2, max: 9 }));
  if (op === 13) output.push(flag('Counter option', at + 7, 3),
    choice('Counter mode', at + 7, 4, 2, ['Standard', 'No overload', 'Auto', 'Reverse']),
    choice('Counter outputs', at + 6, 7, 1, ['Single', 'Multi']));
  if (op === 16) output.push(setting('Positions', at + 6, 3, 4, { offset: 1, max: 16 }));
  if (hasPulse(b)) {
    pulse.push(flag('Enable timed output', ext, 3), computed('Pulse time (ms)',
      d => getBits(d, ext, 6, 7) | (d[ext + 1] & 128),
      (d, n) => { setBits(d, ext, 6, 7, n & 127); setBits(d, ext + 1, 7, 1, n >> 7); },
      { key: 'pulse-' + i, min: 1, max: 255 }),
    choice('Time multiplier', ext, 4, 2, ['×1', '×10', '×100', '×1000']));
    if (firmwareWord(b) >= 0x2185) pulse.push(choice('Timing mode', ext + 1, 5, 2, ['Pulse', 'Delay']));
  }
  return { fields, output, pulse };
}
