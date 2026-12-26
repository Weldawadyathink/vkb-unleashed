// What the bytes mean. Layout from docs/BLOCK-*.md.
//
// `conf` says how far to trust a field. 'verified' means its effect was observed on a real
// stick: the field was changed and the stick's HID descriptor or input report changed the way
// the name predicts (docs/BLOCK-AXES.md records each observation). 'static' is a reading of
// the vendor tool's code only. The UI asks before the first change to a static field.

import { CLASSIC_SIZE, firmwareWord, hasButtonExtension, isProfileSize } from './block';

export type Confidence = 'verified' | 'static';

export interface FieldDef {
  key: string;
  label: string;
  /** Position inside the record: byte offset, first bit, width in bits (may span bytes, LSB first). */
  byte: number;
  bit: number;
  width: number;
  kind: 'bool' | 'uint' | 'enum' | 'tenths';
  options?: string[];
  conf: Confidence;
  hint?: string;
  min?: number;
  max?: number;
  /** Stored value = shown value - offset (the tool stores many 1-based numbers minus one). */
  offset?: number;
}

function checkSpan(block: Uint8Array, at: number, bit: number, width: number) {
  if (!Number.isInteger(at) || at < 0 || !Number.isInteger(bit) || bit < 0 ||
      !Number.isInteger(width) || width < 1 || width > 32 || at * 8 + bit + width > block.length * 8)
    throw new RangeError('Setting lies outside the parameter block.');
}

export function getBits(block: Uint8Array, at: number, bit: number, width: number): number {
  checkSpan(block, at, bit, width);
  let v = 0;
  for (let i = 0; i < width; i++) {
    const p = bit + i;
    v |= ((block[at + (p >> 3)] >> (p & 7)) & 1) << i;
  }
  return v >>> 0;
}

export function setBits(block: Uint8Array, at: number, bit: number, width: number, value: number): void {
  checkSpan(block, at, bit, width);
  if (!Number.isInteger(value) || value < 0 || value >= 2 ** width)
    throw new RangeError('This value does not fit the setting.');
  for (let i = 0; i < width; i++) {
    const p = bit + i;
    const mask = 1 << (p & 7);
    if ((value >> i) & 1) block[at + (p >> 3)] |= mask;
    else block[at + (p >> 3)] &= ~mask;
  }
}

export const readField = (block: Uint8Array, base: number, f: FieldDef) =>
  getBits(block, base + f.byte, f.bit, f.width) + (f.offset ?? 0);

export function writeField(block: Uint8Array, base: number, f: FieldDef, shown: number): void {
  if (!Number.isInteger(shown) || shown < (f.min ?? -Infinity) || shown > (f.max ?? Infinity))
    throw new RangeError('Invalid value for ' + f.label + '.');
  const raw = shown - (f.offset ?? 0);
  setBits(block, base + f.byte, f.bit, f.width, raw);
}

// ---------------------------------------------------------------- axes ---

export const AXIS_SLOTS = 16;
export const CURVE_COUNT = 8;
export const CURVE_POINTS = 10;
function slot(n: number, limit = AXIS_SLOTS) {
  if (!Number.isInteger(n) || n < 0 || n >= limit) throw new RangeError('Slot is outside this table.');
  return n;
}
export const logicalAxisBase = (n: number) => (slot(n) < 8 ? 0x3c + 8 * n : 0x61a + 8 * (n - 8));
export const physicalAxisBase = (n: number) => (slot(n) < 8 ? 0x7c + 8 * n : 0x65a + 8 * (n - 8));
export const curveBase = (n: number) => 0xbc + CURVE_POINTS * slot(n, CURVE_COUNT);
export const curveNumberAt = (n: number) => 0x69a + 2 * slot(n);

export const HID_USAGES = ['X', 'Y', 'Z', 'Rot X', 'Rot Y', 'Rot Z', 'Slider', 'Dial', 'Wheel', 'Rudder',
  'Throttle', 'Accelerator', 'Flaps', 'Aileron', 'Aileron trim', 'Elevator'];
export const INPUT_TYPES = ['D_MaRS', 'Analogue', 'A_MaRS', 'Virtual', 'V_MaRS', 'Trimmer', 'Shunt', '7'];

export const LOGICAL_AXIS: FieldDef[] = [
  { key: 'en', label: 'Enabled', byte: 0, bit: 4, width: 1, kind: 'bool', conf: 'verified' },
  { key: 'vis', label: 'Visible to the PC', byte: 0, bit: 5, width: 1, kind: 'bool', conf: 'verified' },
  { key: 'inv', label: 'Inverted', byte: 0, bit: 6, width: 1, kind: 'bool', conf: 'verified' },
  { key: 'ctr', label: 'Has a centre', byte: 0, bit: 7, width: 1, kind: 'bool', conf: 'verified' },
  { key: 'src', label: 'Physical axis', byte: 0, bit: 0, width: 4, kind: 'uint', offset: 1, min: 1, max: 16, conf: 'verified',
    hint: 'Which sensor feeds this axis' },
  { key: 'usage', label: 'Appears as', byte: 1, bit: 0, width: 4, kind: 'enum', options: HID_USAGES, conf: 'verified' },
  { key: 'prec', label: 'Precision (bits)', byte: 2, bit: 0, width: 4, kind: 'uint', min: 8, max: 15, conf: 'verified' },
  { key: 'dzlo', label: 'Deadzone, centre / low (%)', byte: 3, bit: 0, width: 8, kind: 'tenths', conf: 'verified' },
  { key: 'dzhi', label: 'Deadzone, high (%)', byte: 4, bit: 0, width: 8, kind: 'tenths', conf: 'verified' },
  { key: 'rel', label: 'Relative mode', byte: 6, bit: 7, width: 1, kind: 'bool', conf: 'static' },
];

export const PHYSICAL_AXIS: FieldDef[] = [
  { key: 'filter', label: 'Filter grade', byte: 1, bit: 5, width: 3, kind: 'uint', min: 0, max: 7, conf: 'static',
    hint: 'Smoothing. 0 = manual / off. Writes and reads back, but its effect has not been observed' },
  { key: 'thr', label: 'Dynamic filter threshold', byte: 2, bit: 0, width: 8, kind: 'uint', min: 0, max: 255, conf: 'static' },
  { key: 'hf', label: 'H-filter', byte: 0, bit: 4, width: 3, kind: 'uint', min: 0, max: 7, conf: 'static' },
  { key: 'inv', label: 'Sensor inverted', byte: 0, bit: 2, width: 1, kind: 'bool', conf: 'verified' },
  { key: 'acn', label: 'Auto-centre', byte: 0, bit: 0, width: 1, kind: 'bool', conf: 'static' },
  { key: 'acl', label: 'Auto-calibrate', byte: 0, bit: 1, width: 1, kind: 'bool', conf: 'static' },
  { key: 'eq', label: 'Response curve on', byte: 3, bit: 4, width: 1, kind: 'bool', conf: 'verified' },
  { key: 'mpl', label: 'Multiplier', byte: 1, bit: 0, width: 4, kind: 'uint', min: 1, max: 15, conf: 'verified',
    hint: 'Each step doubles the deflection from centre' },
];

/** Sensor type of a physical axis: three bits scattered over the record. */
export function inputType(block: Uint8Array, n: number): string {
  return INPUT_TYPES[sensorType(block, n)];
}

export function sensorType(block: Uint8Array, n: number) {
  const b = physicalAxisBase(n);
  return getBits(block, b, 3, 1) | (getBits(block, b + 3, 3, 1) << 1) | (getBits(block, b + 3, 7, 1) << 2);
}

/** A physical slot holding the factory template for "no sensor here". */
export function physicalAxisUnused(block: Uint8Array, n: number): boolean {
  const b = physicalAxisBase(n);
  return block[b + 4] === 0xff && block[b + 5] === 0xff && block[b + 6] === 0 && block[b + 7] === 0;
}

// ------------------------------------------------------------- buttons ---

export const LINES = 128;
export const extensionEntry = (line: number) => 0x800 + 2 * slot(line, LINES);
export const physicalEntry = (line: number) => 0x10c + 2 * line;

/** Physical encoders and inline logic reserve a second contact for data. */
export function physicalOwners(b: Uint8Array) {
  const out = new Int16Array(128);
  for (let i = 0; i < 128; i++) {
    out[i] = i;
    const code = b[physicalEntry(i)] >> 3;
    if ((code === 4 || code === 12) && i < 127) { out[i + 1] = i; i++; }
  }
  return out;
}

export const logicalEntry = (line: number) => 0x20c + 2 * line;

export const auxiliary = ['Swap', 'Remap', 'Switch', 'Invert', 'Switch zero', 'Split reverse', 'Switch off', 'Attenuator'];
export const auxiliarySource = (data: number, ext: number) => 1 + ((data >> 3) & 7) + ((ext & 128) ? 8 : 0);
export const auxiliaryTarget = (data: number, ext: number) => 1 + (data & 7) + ((ext & 64) ? 8 : 0);
export function auxiliaryAction(code: number, data: number, ext: number) {
  const base = code & 3;
  if (data & 128) {
    if (base === 2) return auxiliarySource(data, ext) === auxiliaryTarget(data, ext) ? 6 : 4;
    if (base === 3) return 5;
  }
  return (ext & 1) && base === 0 && !(data & 128) ? 7 : base;
}

export const inlineOperators = ['AND', 'OR', 'XOR', 'RS', 'RT', 'CMP', 'JMP'];
export const inlineOperation = (flags: number) => ((flags >> 5) & 3) | ((flags >> 2) & 4);
const PHYS_TYPES: Record<number, string> = { 2: 'Fix axes', 4: 'Boolean', 6: 'Trimmer', 13: 'Curves v2' };
const POV_DIR = ['up', 'right', 'down', 'left'];
const GENERATORS = ['G1', 'G8', 'GT', 'GT+', 'GTR', 'GTR2', 'GTE', 'GTE+'];
const TEMPO = ['1', '2', '3', '3S', '3A', '4'];
const ENCODER = ['virtual', 'advanced', '1/4', '2/4', '4/4'];
const SHIFT_MODE = ['', 'alternate', 'cyclic'];

export interface PhysicalFn { kind: string; detail: string; plain: boolean; wide: boolean }

export function radioSummary(data: number) {
  return 'group ' + ((data >> 5) + 1) + (data & 1 ? ', master' : '') + (data & 2 ? ', alternate' : '');
}

/** What a wired line is. `wide` records also consume the next line's entry. `line` is 0-based. */
export function physicalFunction(block: Uint8Array, line: number): PhysicalFn {
  const at = physicalEntry(line);
  const b0 = block[at], b1 = block[at + 1];
  if (b0 & 0x80) {
    const s1 = b0 & 0x7f, s2 = b1 & 0x7f;
    const sh = (s: number) => (s === 0x7f || s === line ? null : s + 1);
    const parts = [sh(s1) && `SHIFT1 → line ${sh(s1)}`, sh(s2) && `SHIFT2 → line ${sh(s2)}`].filter(Boolean);
    return { kind: 'Button', detail: parts.join(', '), plain: true, wide: false };
  }
  const type = b0 >> 3, sub = b0 & 7;
  const to = (b1 & 0x7f) + 1;                                  // most functions name another line as "line − 1"
  let kind = PHYS_TYPES[type] ?? `Type ${type}`, detail = '';
  if (type === 0) {
    const ext = hasButtonExtension(block) ? block[0x800 + 2 * line] : 0;
    const action = auxiliaryAction(b0, b1, ext);
    kind = 'AUX axes';
    detail = auxiliary[action] + ' · axis ' + auxiliarySource(b1, ext);
    if (![3, 5, 6].includes(action)) detail += ' → axis ' + auxiliaryTarget(b1, ext);
  }
  else if (type === 1) { kind = 'Generator'; detail = `${GENERATORS[sub]}, value ${((b1 + 1) & (sub === 4 || sub === 5 ? 0x3f : 0x7f))}`; }
  else if (type === 3) { kind = 'Cyclic switch'; detail = `${sub + 1} positions from line ${((b1 + 1) & 0x7f)}`; }
  else if (type === 4) detail = line === 127 ? 'Incomplete' : inlineOperators[inlineOperation(block[at + 3])] ?? 'Unknown operation';
  else if (type === 5) {
    kind = ['Sync', 'Replica button', 'Curves', 'Curves (alt)', 'Rel axes', 'Rel axes', 'uStick switch', 'Parametric'][sub];
    if (sub === 1) detail = `of line ${to}`;
    if (sub === 6) detail = `hat ${(b1 & 3) + 1}, ${['button', 'cyclic', 'tempo', 'SHIFT', 'SubSHIFT', 'tempo B'][(b1 >> 2) & 7] ?? '?'}`;
  }
  else if (type === 7) { kind = sub < 4 ? 'POV switch' : 'uPOV switch'; detail = sub < 4 ? `hat ${(b1 & 3) + 1}, ${POV_DIR[sub]}` : ''; }
  else if (type === 8) { kind = sub < 4 ? 'ButtonX' : 'Switch CB'; detail = sub < 4 ? `line ${to} under SubSHIFT 7` : `complement on line ${to}`; }
  else if (type === 9) {                       // bits 0-1 are a mask, bit 2 = also send a button, b1 + 1 = mode
    kind = sub & 3 ? 'SHIFT' : 'SHIFT (none selected)';
    detail = [sub & 1 && 'SHIFT1', sub & 2 && 'SHIFT2', sub & 4 && 'also a button', SHIFT_MODE[(b1 + 1) & 3]].filter(Boolean).join(' + ');
  }
  else if (type === 10) { kind = `Tempo ${TEMPO[sub] ?? sub}`; detail = sub === 3 ? '' : `long press → line ${to}`; }
  else if (type === 11) {
    if (sub === 4 && b1 >> 5 === 7) { kind = 'ButAlt'; detail = [b1 & 1 ? 'starts on' : 'starts off', !(b1 & 2) && 'pulse'].filter(Boolean).join(', '); }
    else if (sub === 4) { kind = 'Radiobutton'; detail = radioSummary(b1); }
    else if (sub === 5) kind = 'Rotary switch';
    else if (sub === 6) { kind = 'Dependent button'; detail = `master: line ${to}`; }
    else { kind = 'Toggle'; detail = (b1 & 0x7f) === line ? 'pulse on close' : `on open → line ${to}`; }
  }
  else if (type === 12) { kind = 'Encoder'; detail = ENCODER[sub] ?? `mode ${sub}`; }
  else if (type === 14) {
    if (sub === 0) { kind = `SubSHIFT ${b1 & 7}`; detail = [b1 & 8 && 'alternate', b1 & 0x80 && 'also a button'].filter(Boolean).join(' + '); }
    else if (b1 & 0x80) { kind = 'ButtonM'; detail = `line ${to}, modal switch ${sub}`; }
    else { kind = 'ButtonS'; detail = `line ${to} under SubSHIFT ${sub}`; }
  }
  else if (type === 15) kind = 'No function';
  return { kind, detail, plain: false, wide: type === 4 || type === 12 };
}

export interface LogicalFn { kind: string; detail: string; button: number | null; auto: boolean }

const HAT_DIR = ['up', 'up-right', 'right', 'down-right', 'down', 'down-left', 'left', 'up-left'];

/** What a line sends to the PC. `button` is the joystick button number when it sends one; `line` is 0-based. */
export function logicalFunction(block: Uint8Array, line: number): LogicalFn {
  const at = logicalEntry(line);
  const lo = block[at], hi = block[at + 1];
  // FF FF is "AutoMapping": the line sends the button with its own number (confirmed on hardware).
  if (lo === 0xff) return hi === 0xff ? { kind: 'Auto', detail: '', button: line + 1, auto: true }
    : { kind: 'Stored output', detail: 'FF ' + hi.toString(16).padStart(2, '0'), button: null, auto: false };
  if (lo & 0x80) {
    const second = hi === 0xff ? '' : `+ button ${((hi + 1) & 0x7f)}`;
    return { kind: 'Button', detail: second, button: (lo & 0x7f) + 1, auto: false };
  }
  const v = (hi + 1) & 0xff;
  if (lo === 0x74) return { kind: 'Hat', detail: `hat ${(v >> 6) + 1}, ${HAT_DIR[v & 7]}`, button: null, auto: false };
  const named: Record<number, string> = { 0x76: 'Macro', 0x77: 'Mouse', 0x78: 'System', 0x79: 'Multimedia',
    0x7a: 'Audio', 0x7b: 'Application', 0x7c: 'Void', 0x7f: 'No function' };
  if (named[lo]) return { kind: named[lo], detail: lo === 0x76 ? `#${v & 0x7f}` : lo >= 0x78 && lo <= 0x7b ? `entry ${hi + 1}` : '', button: null, auto: false };
  return { kind: 'Keyboard', detail: `HID key 0x${(lo + 1).toString(16)}`, button: null, auto: false };
}

export type LogicalChoice = 'button' | 'auto' | 'none';

/** Set what a line sends: a numbered button, the button with the line's own number, or nothing. */
export function setLogical(block: Uint8Array, line: number, choice: LogicalChoice, button = line + 1): void {
  if (line < 0 || line >= LINES || !Number.isInteger(line)) throw new RangeError('Select line 1–128.');
  if (choice === 'button' && (!Number.isInteger(button) || button < 1 || button > 127))
    throw new RangeError('Explicit buttons are 1–127. Use Auto on line 128 for button 128.');
  const at = logicalEntry(line);
  block[at] = choice === 'auto' ? 0xff : choice === 'none' ? 0x7f : 0x80 | ((button - 1) & 0x7f);
  block[at + 1] = 0xff;
}

export function setLogicalButton(block: Uint8Array, line: number, button: number | null): void {
  setLogical(block, line, button === null ? 'auto' : 'button', button ?? undefined);
}

// ---------------------------------------------------------------- LEDs ---

export const LED_EVENTS_AT = 0x3b8;
export const LED_EVENT_SIZE = 6;
export const LED_EVENT_MAX = 52;
// Classic stops at the last byte of the 1 KiB file. V20 has two separate lists.
export const ledCount = (b: Uint8Array) => !isProfileSize(b.length) ? 0 : b.length === CLASSIC_SIZE ? 12 :
  firmwareWord(b) >= 0x2080 ? LED_EVENT_MAX : 32;
export const LED_EVENT_TYPES = ['External', 'Always', 'SHIFT', 'Fix axis', 'Calibration', 'Physical button', 'Virtual button',
  'Logical button', 'Axis in centre', 'MaRS fault', 'Calibration fault', 'SubSHIFT', 'Rudder connect', 'BUS error',
  'POV active', 'Mouse active', 'Profile N', 'Cyclic switch', 'P-alternate function', 'V-alternate function',
  'Boolean function', 'Detents set', 'Detents state', 'Trimmer in centre'];
export const LED_MODES = ['Off', 'Constant', 'Slow blink', 'Fast blink', 'Ultra-fast blink', 'Flash', 'Mode 6', 'Mode 7'];
export const LED_COLOR_MODES = ['Color 1', 'Color 2', '1 then 2', '2 then 1', 'Mix 1 + 2', 'Pulse color 1', 'Pulse color 2', 'Mode 7'];

export interface LedEvent {
  index: number; at: number; empty: boolean; led: number; type: number; typeName: string;
  c1: [number, number, number]; c2: [number, number, number]; mode: number; colorMode: number; param: number; inverted: boolean;
}

export function ledEvent(block: Uint8Array, index: number): LedEvent {
  return ledEventAt(block, index, LED_EVENTS_AT + index * LED_EVENT_SIZE);
}

export function ledEventAt(block: Uint8Array, index: number, at: number): LedEvent {
  if (!Number.isInteger(at) || at < 0 || at + LED_EVENT_SIZE > block.length) throw new RangeError('Invalid LED rule location.');
  const g = (bit: number, w = 3) => getBits(block, at, bit, w);
  const b3 = block[at + 3];
  const type = (b3 & 0x0f) + ((b3 >> 5) & 1) * 16;
  return {
    index, at, empty: block.subarray(at, at + LED_EVENT_SIZE).every((x) => x === 0),
    led: block[at + 5] & 0x7f, type, typeName: LED_EVENT_TYPES[type] ?? `Type ${type}`,
    c1: [g(0), g(3), g(6)], c2: [g(9), g(12), g(15)], mode: g(18), colorMode: g(21),
    param: block[at + 4], inverted: !!(b3 & 0x10),
  };
}

/** A 3-bit-per-channel colour as CSS. */
export const ledCss = ([r, g, b]: [number, number, number]) =>
  `rgb(${Math.round((r / 7) * 255)}, ${Math.round((g / 7) * 255)}, ${Math.round((b / 7) * 255)})`;

// ----------------------------------------------------- external devices ---

export const EXT_TYPES: Record<number, string> = { 0: 'None', 1: 'Generic device', 2: 'TRudder', 3: 'KG12', 4: 'KG12 Twist',
  5: 'GF Base L', 6: 'GF Base', 7: 'MCG', 8: 'SCG', 9: 'SCG-L', 10: 'TMW Adapter', 11: 'F14 Stick', 12: 'MCG Ultimate',
  13: 'SEM', 14: 'THQ', 15: 'FSM.DIY', 16: 'FSM.GA', 17: 'FSM.XX', 18: 'STEM', 19: 'MTG-R', 20: 'MTG-L', 21: 'MTS-R',
  22: 'MTS-L', 23: 'TR3', 24: 'RP', 25: 'LP',
  26: 'SCG-M R', 27: 'SCG-M L', 28: 'SCG-U R', 29: 'SCG-U L', 31: 'NXT Joker' };

export interface ExtDevice { index: number; type: number; name: string; registers: number; leds: number; firstLed: number; port: number }

export function extDevice(block: Uint8Array, index: number): ExtDevice {
  return extDeviceAt(block, index, 0x330 + 16 * index);
}

export function extDeviceAt(block: Uint8Array, index: number, at: number): ExtDevice {
  const type = block[at + 2] & 0x1f;
  return {
    index, type, name: EXT_TYPES[type] ?? `Type ${type}`,
    registers: getBits(block, at + 4, 4, 5), leds: getBits(block, at + 5, 6, 6), firstLed: getBits(block, at + 6, 4, 6),
    port: getBits(block, at + 3, 2, 3) + 1,
  };
}

// -------------------------------------------------------------- regions ---

export interface Region { start: number; end: number; name: string; group: 'header' | 'options' | 'axes' | 'buttons' | 'ext' | 'leds' | 'detents' | 'unknown' | 'unused' }

export const REGIONS: Region[] = [
  { start: 0x000, end: 0x009, name: 'Header: marker, type, CRC-32, firmware', group: 'header' },
  { start: 0x00a, end: 0x03b, name: 'Global options, mouse, POV hats', group: 'options' },
  { start: 0x03c, end: 0x07b, name: 'Logical axes 0–7', group: 'axes' },
  { start: 0x07c, end: 0x0bb, name: 'Physical axes 0–7', group: 'axes' },
  { start: 0x0bc, end: 0x10b, name: 'Response curves', group: 'axes' },
  { start: 0x10c, end: 0x20b, name: 'Physical button table', group: 'buttons' },
  { start: 0x20c, end: 0x30b, name: 'Logical button table', group: 'buttons' },
  { start: 0x30c, end: 0x31b, name: 'Axis → buttons', group: 'axes' },
  { start: 0x31c, end: 0x323, name: 'Folding trigger', group: 'ext' },
  { start: 0x324, end: 0x326, name: 'Undocumented bytes after trigger', group: 'unknown' },
  { start: 0x327, end: 0x327, name: 'Modifier delay, encoder reports and trim time', group: 'options' },
  { start: 0x328, end: 0x32a, name: 'Brake lever', group: 'ext' },
  { start: 0x32b, end: 0x32b, name: 'Undocumented byte after brake', group: 'unknown' },
  { start: 0x32c, end: 0x32d, name: 'System address', group: 'options' },
  { start: 0x32e, end: 0x32f, name: 'Configured serial number', group: 'options' },
  { start: 0x330, end: 0x3af, name: 'External devices', group: 'ext' },
  { start: 0x3b0, end: 0x4ef, name: 'LED masks and events', group: 'leds' },
  { start: 0x4f0, end: 0x5df, name: 'Boolean functions', group: 'buttons' },
  { start: 0x5e0, end: 0x619, name: 'More options, POV 2–3', group: 'options' },
  { start: 0x61a, end: 0x6b9, name: 'Axes 8–15, curve numbers', group: 'axes' },
  { start: 0x6ba, end: 0x731, name: 'Boolean timing and groups', group: 'buttons' },
  { start: 0x732, end: 0x78f, name: 'Not decoded', group: 'unknown' },
  { start: 0x790, end: 0x7cf, name: 'Trimmer sources', group: 'axes' },
  { start: 0x7d0, end: 0x7ff, name: 'LED gauges', group: 'leds' },
  { start: 0x800, end: 0x8ff, name: 'Button table extension', group: 'buttons' },
  { start: 0x900, end: 0xaff, name: 'Advanced Mapping virtual layer', group: 'unknown' },
  { start: 0xb00, end: 0xdb1, name: 'Detents', group: 'detents' },
  { start: 0xdb2, end: 0xfff, name: 'Unused', group: 'unused' },
];
export const regionOf = (offset: number) => REGIONS.find((r) => offset >= r.start && offset <= r.end)!;
