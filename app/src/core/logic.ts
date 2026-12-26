import { BLOCK_SIZE, CLASSIC_SIZE, firmwareWord, NG_PAIR, NG_RECORD } from './block';
import { getBits, setBits } from './schema';
import { boundedIndex, choice, computed, flag, setting, type Setting } from './settings';

export const OPERATIONS = ['Off', 'NOT / pass-through', 'AND · 2', 'OR · 2', 'XOR · 2', 'AND · 3', 'OR · 3', 'XOR · 3',
  'RS trigger', 'RT trigger', 'RST trigger', 'JK trigger', 'D trigger', 'M counter', 'Comparator 1', 'Comparator 2',
  'Modal switch', 'Axis to buttons', 'Function generator'];
export const LAYERS = ['Physical', 'Virtual', 'Logical', 'P-Alt', 'Shift', 'SubShift', 'Boolean', 'LED event'];
export const signalLimits = [128, 128, 128, 128, 2, 7, 30, 52, 15];
const destinations = ['Physical', 'Virtual', 'Shift', 'SubShift', 'No output'];
const modalSources = [...LAYERS.slice(0, 7), 'Cyclic switch'];
const modalShifts = ['Off', ...LAYERS.slice(0, 7)];
export const LOGIC_COUNT = 30;
export const logicBase = (i: number, b?: Uint8Array) =>
  (b?.length === NG_PAIR ? NG_RECORD + 0x470 : 0x4f0) + boundedIndex(i, LOGIC_COUNT) * 8;
// NG uses a separate version scheme. Bytes 8–9 aren't an XT firmware word.
export const splitCounter = (b: Uint8Array) => b.length === NG_PAIR || firmwareWord(b) >= 0x219c;
export const logicExtension = (i: number) => 0x6ba + boundedIndex(i, LOGIC_COUNT) * 4;
export const logicType = (b: Uint8Array, i: number) => getBits(b, logicBase(i, b) + 5, 6, 5);
export const hasPulse = (b: Uint8Array) => b.length === BLOCK_SIZE && firmwareWord(b) >= 0x2173;
export const logicGroup = (b: Uint8Array, i: number) => hasPulse(b) ? (b[logicExtension(i) + 3] >> 5) + 1 : 1;
export const modalNumber = (b: Uint8Array, i: number) => getBits(b, logicBase(i, b) + 6, 3, 4) + 1;

/** A ButtonM uses a consecutive bank per modal switch. Its optional
 * modifier adds another bank with the same number of positions. */
export function modalSwitches(b: Uint8Array) {
  const result: { rule: number; number: number; positions: number; shifted: boolean; neutral: boolean }[] = [];
  if (b.length === CLASSIC_SIZE) return result;
  for (let rule = 0; rule < LOGIC_COUNT; rule++) {
    if (logicType(b, rule) !== 16) continue;
    const at = logicBase(rule, b);
    result.push({ rule, number: modalNumber(b, rule), positions: b[at + 1] + 1,
      shifted: !!getBits(b, at + 4, 6, 3), neutral: !!(b[at + 5] & 8) });
  }
  return result;
}

// The channel order in the file is top, bottom, middle in the configurator.
// In particular a one-input element uses the *middle* channel, not the top.
const middle = [2], pair = [0, 1], triple = [0, 1, 2], none: number[] = [];
function slots(op: number) {
  if (op === 1 || op === 18) return middle;
  if (op >= 2 && op <= 4 || op === 8 || op === 9) return pair;
  if (op >= 5 && op <= 13) return triple;
  return none;
}
const pinNames: Record<number, string[]> = {
  8: ['Reset', 'Set'], 9: ['Reset', 'Toggle'], 10: ['Reset', 'Set', 'Toggle'], 11: ['J', 'K', 'Clock'],
  12: ['Data', 'Reset', 'Clock'], 13: ['Direction', 'Reset', 'Count'], 18: ['Enable'],
};
const separate = (b: Uint8Array, at: number) => splitCounter(b) && !!(b[at + 7] & 8);
export interface LogicSignal {
  slot: number; layer: number; number: number; width: number; inverted: boolean; edge: boolean; name: string;
}

/** Active digital sources only. A modal switch consumes consecutive positions.
 * Its optional shift input numbers layers from one, since zero disables it. */
export function logicSignals(b: Uint8Array, i: number): LogicSignal[] {
  const at = logicBase(i, b), op = logicType(b, i);
  if (op === 16) {
    const layer = b[at + 4] & 7, shift = getBits(b, at + 4, 6, 3);
    const signals: LogicSignal[] = [{ slot: 0, layer: layer === 7 ? 8 : layer, number: b[at] + 1,
      width: layer === 7 ? 1 : b[at + 1] + 1, inverted: false, edge: false, name: 'Position' }];
    if (shift) signals.push({ slot: 2, layer: shift - 1, number: b[at + 2] + 1, width: 1,
      inverted: false, edge: false, name: 'Shift' });
    return signals;
  }
  const names = op === 13 && separate(b, at) ? ['Count down', 'Reset', 'Count up'] : pinNames[op];
  return slots(op).map((slot, n) => ({
    slot, layer: getBits(b, at + 4, slot * 3, 3), number: b[at + slot] + 1, width: 1,
    inverted: !!(b[at + 5] & (4 << slot)), edge: !!(b[at + 7] & (1 << slot)) || (op === 11 || op === 12) && slot === 2,
    name: names?.[n] ?? 'Input ' + (n + 1),
  }));
}

export function logicOutputCount(b: Uint8Array, i: number) {
  const at = logicBase(i, b), op = logicType(b, i);
  if (!op || op === 16 || b[at + 3] === 255) return 0;
  if (op < 13 && b[at + 3] < 128) return getBits(b, at + 6, 3, 2) + 1;
  if (op === 13 && b[at + 6] & 128) return getBits(b, at + 6, 3, 4) + 2;
  if (op === 17) return getBits(b, at + 4, 6, 3) ? b[at + 1] : 2;
  return 1;
}

/** Follow reordered LED records in active inputs. Layer 7 of a modal switch
 * denotes a cyclic switch or a Boolean shift, never a lighting event. */
export function relinkEvents(b: Uint8Array, from: number, to: number) {
  for (let i = 0; i < LOGIC_COUNT; i++) {
    for (const s of logicSignals(b, i)) {
      if (s.layer !== 7) continue;
      const at = logicBase(i, b) + s.slot, id = b[at];
      if (id === from) b[at] = to;
      else if (id > from && id <= to) b[at]--;
      else if (id < from && id >= to) b[at]++;
    }
  }
}

export function unavailableLogic(b: Uint8Array, n: number) {
  if (b.length === CLASSIC_SIZE) return 'Classic controllers use paired physical entries for Boolean logic.';
  if (b.length === NG_PAIR) return;
  if (n === 17 && firmwareWord(b) < 0x2139) return 'Axis to buttons requires firmware 2.13.9 or later.';
  if (n >= 14 && n <= 16 && firmwareWord(b) < 0x2120) return 'This operation requires firmware 2.12.0 or later.';
}

export function setLogicType(b: Uint8Array, i: number, n: number) {
  if (!Number.isInteger(n) || !OPERATIONS[n]) throw new Error('Unknown Boolean function.');
  const unavailable = unavailableLogic(b, n);
  if (unavailable) throw new Error(unavailable);
  const at = logicBase(i, b), previous = logicType(b, i);
  if (previous === n) return;
  if (n && !previous && b.subarray(at, at + 8).every((v, j) => !v || b.length === NG_PAIR && j === 7 && !(v & 0x3f))) {
    // Leave new records disconnected until explicitly routed.
    b[at + 1] = 1; b[at + 2] = n === 1 || n === 18 ? 0 : 2; b[at + 3] = 255;
    if (n === 14 || n === 15) { b[at + 1] = 50; b[at + 2] = 75; }
    if (n === 17) { b[at + 1] = 5; setBits(b, at + 4, 6, 3, 2); }
  }
  if (n === 16 || n === 17) b[at + 5] &= n === 16 ? ~0x34 : ~0x3c;
  setBits(b, at + 5, 6, 5, n);
}

// Do not erase or transfer unknown bits of the extension, including its third byte.
export function copyLogicExtension(target: Uint8Array, to: number, source?: Uint8Array, from = to) {
  applyLogicExtension(target, to, source, logicExtension(from));
}

export function applyLogicExtension(target: Uint8Array, to: number, source?: Uint8Array, start = 0) {
  if (!hasPulse(target)) return;
  const at = logicExtension(to);
  const masks = [0xf8, firmwareWord(target) >= 0x2185 ? 0xff : 0x9f, 0, 0xe0];
  for (let k = 0; k < masks.length; k++) {
    const mask = masks[k];
    target[at + k] = (target[at + k] & ~mask) | ((source?.[start + k] ?? 0) & mask);
  }
}

export function clearLogic(b: Uint8Array, i: number, source?: Uint8Array) {
  const at = logicBase(i, b);
  if (source && source.length !== b.length) throw new Error('Use the same profile format to reset a Boolean record.');
  const reserved = b.length === NG_PAIR ? b[at + 7] & 0xc0 : 0;
  if (source) b.set(source.subarray(at, at + 8), at); else b.fill(0, at, at + 8);
  if (b.length === NG_PAIR) b[at + 7] = reserved | (b[at + 7] & 0x3f);
  copyLogicExtension(b, i, source);
}

export function destination(b: Uint8Array, at: number) {
  const n = b[at + 3];
  return n === 255 ? 4 : n === 128 || n === 129 ? 2 : n >= 144 && n <= 150 ? 3 : n < 128 ? getBits(b, at + 5, 1, 1) : 5;
}

export function logicTarget(b: Uint8Array, i: number) {
  if (logicType(b, i) === 16) return 'Modal switch ' + modalNumber(b, i);
  const at = logicBase(i, b), layer = destination(b, at), value = b[at + 3];
  if (layer === 4) return 'No output';
  if (layer === 5) return 'Stored target ' + value;
  return destinations[layer] + ' ' + (value - [0, 0, 128, 144][layer] + 1);
}

function inputSettings(b: Uint8Array, at: number, j: number, name: string, layers = LAYERS, shift = false) {
  const layer = getBits(b, at + 4, 3 * j, 3);
  const max = (v: number) => layers === modalSources && v === 7 ? 15 : signalLimits[v - +shift] ?? 128;
  const fields = [computed(name + ' layer', d => getBits(d, at + 4, j * 3, 3), (d, n) => {
    setBits(d, at + 4, 3 * j, 3, n);
    if (d[at + j] >= max(n)) d[at + j] = 0;
  }, { choices: layers })];
  if (!shift || layer) fields.push(setting(name + ' number', at + j, 0, 8, { offset: 1, max: max(layer) }));
  return fields;
}

function digitalSettings(b: Uint8Array, i: number) {
  const at = logicBase(i, b), op = logicType(b, i);
  return logicSignals(b, i).flatMap(({ slot, name }, n) => {
    const fields = inputSettings(b, at, slot, name);
    const label = name === 'Input ' + (n + 1) ? 'input ' + (n + 1) : name.toLowerCase();
    fields.push(flag('Invert ' + label, at + 5, slot + 2));
    if ((op !== 11 && op !== 12) || slot !== 2) fields.push(flag('Edge trigger ' + (n + 1), at + 7, slot));
    return fields;
  });
}

function logicInputs(b: Uint8Array, i: number) {
  const at = logicBase(i, b), op = logicType(b, i);
  if ([14, 15, 17].includes(op)) {
    const fields = [choice('Axis source', at + 4, 0, 2, ['Virtual', 'Logical', 'Trimmer']),
      setting('Input axis', at, 0, 5, { offset: 1, max: b.length === NG_PAIR ? 32 : 16 }),
      choice('Hysteresis (%)', at, 5, 2, ['0', '0.1', '0.2', '0.5'])];
    if (op === 17) {
      fields.push(setting('Number of zones', at + 1, 0, 8, { max: 15, hint: 'Use at least two zones for movement across boundaries.' }),
        choice('Zone mode', at + 4, 6, 3, ['Edge 1 · up and down', 'Edge 2 · pulse per zone', 'Zone · hold per zone']));
    } else {
      fields.push(setting('First threshold (%)', at + 1, 0, 8, { max: 100 }));
      if (!(b[at + 4] & 3)) fields.push(flag('Reverse first threshold', at + 5, 3));
      if (op === 15) {
        fields.push(setting('Second threshold (%)', at + 2, 0, 8, { max: 100 }));
        if (!(b[at + 4] & 3)) fields.push(flag('Reverse second threshold', at + 5, 4));
      }
    }
    return fields;
  }
  if (op === 16) return [
    ...inputSettings(b, at, 0, 'Position', modalSources),
    setting('Positions', at + 1, 0, 8, { offset: 1, max: 8 }),
    flag('Neutral position', at + 5, 3, { hint: 'Leave the first position unmodified.' }),
    ...inputSettings(b, at, 2, 'Shift', modalShifts, true),
  ];
  const fields = digitalSettings(b, i);
  if (op === 18) fields.unshift(
    choice('Waveform', at + 4, 0, 3, ['Constant', 'Square', 'Sine', 'Triangle', 'Saw up', 'Saw down']),
    setting('Amplitude (%)', at, 0, 8, { offset: 1, max: 100 }), setting('Bias (%)', at + 1, 0, 8, { offset: 1, max: 100 }));
  return fields;
}

function resultSettings(b: Uint8Array, i: number) {
  const at = logicBase(i, b), op = logicType(b, i);
  if (op === 16) return [setting('Modal switch number', at + 6, 3, 4, { offset: 1, max: 4 })];
  const target = destination(b, at);
  const fields = [computed('Output layer', d => destination(d, at), (d, n) => {
    setBits(d, at + 5, 1, 1, n === 1 ? 1 : 0);
    const line = d[at + 3] < 128 ? d[at + 3] : 0;
    d[at + 3] = [line, line, 128, 144, 255][n];
  }, { choices: destinations })];
  if (target < 4) {
    const base = [0, 0, 128, 144][target];
    fields.push(setting('Output number', at + 3, 0, 8, { offset: 1 - base, min: 1, max: [128, 128, 2, 7][target] }));
  }
  if (op !== 17) fields.push(flag('Invert result', at + 5, 5));
  if (op >= 1 && op < 13 && target < 2) {
    fields.push(setting('Consecutive outputs', at + 6, 3, 2, { offset: 1 }));
    if (b[at + 6] & 24) fields.push(flag('Invert hub', at + 6, 5));
  }
  if (op === 13) {
    fields.push(setting('Modulus', at + 6, 3, 4, { offset: 2, max: 16 }));
    if (splitCounter(b)) {
      fields.push(computed('Separate count inputs', d => +(!!(d[at + 7] & 8)), (d, n) => {
        setBits(d, at + 7, 3, 1, n);
        if (n && (d[at + 7] & 0x30) === 0x20) setBits(d, at + 7, 4, 2, 1);
      }, { toggle: true, hint: 'Switches auto reverse to no overload when enabled.' }));
    }
    fields.push(choice('Counter mode', at + 7, 4, 2, separate(b, at) ? ['Standard', 'No overload'] :
      ['Standard', 'No overload', 'Auto reverse']), choice('Counter outputs', at + 6, 7, 1, ['Single', 'Multi']));
  }
  if (op === 18) fields.push(setting('Modulus', at + 6, 3, 4, { offset: 2, max: 9 }));
  return fields;
}

function pulseTime(i: number) {
  const ext = logicExtension(i);
  return computed('Pulse time (ms)', d => getBits(d, ext, 6, 7) | (d[ext + 1] & 128),
    (d, n) => { setBits(d, ext, 6, 7, n & 127); setBits(d, ext + 1, 7, 1, n >> 7); },
    { key: 'pulse-' + i, min: 1, max: 255 });
}

export function pulseDuration(b: Uint8Array, i: number) {
  const ext = logicExtension(i);
  if (!hasPulse(b) || !(b[ext] & 8)) return 0;
  return pulseTime(i).read(b) * 10 ** getBits(b, ext, 4, 2);
}

export function logicFields(b: Uint8Array, i: number) {
  const ext = logicExtension(i), pulse: Setting[] = [], group: Setting[] = [];
  if (hasPulse(b)) {
    group.push(setting('Color group', ext + 3, 5, 3, { offset: 1 }));
    const time = pulseTime(i);
    if (logicType(b, i) !== 16) {
      pulse.push(computed('Enable timed output', d => getBits(d, ext, 3, 1), (d, n) => {
        setBits(d, ext, 3, 1, n);
        if (n && !time.read(d)) time.write(d, 1);
      }, { toggle: true }), time, choice('Time multiplier', ext, 4, 2, ['×1', '×10', '×100', '×1000']));
      if (firmwareWord(b) >= 0x2185) pulse.push(choice('Timing mode', ext + 1, 5, 2, ['Pulse', 'Delay']));
    }
  }
  return { fields: logicInputs(b, i), output: resultSettings(b, i), pulse, group };
}
