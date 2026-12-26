import { CLASSIC_SIZE, NG_PAIR } from './block';
import { crc16 } from './bytes';
import { relinkEvents } from './logic';
import { chainSettings } from './ports';
import { FRAME } from './protocol';
import { getBits, LED_COLOR_MODES, LED_EVENT_MAX, LED_EVENT_SIZE, LED_EVENT_TYPES, LED_EVENTS_AT, LED_MODES,
  ledCount, ledEvent, ledEventAt, setBits, type LedEvent } from './schema';
import { boundedIndex, choice, computed, flag, setting, type Setting } from './settings';

export type RGB = [number, number, number];
export type Lamp = Pick<LedEvent, 'led' | 'c1' | 'c2' | 'mode' | 'colorMode'>;
export { ledCount };
export const eventAt = (i: number) => LED_EVENTS_AT + boundedIndex(i, LED_EVENT_MAX) * LED_EVENT_SIZE;
export const gaugeAt = (i: number) => 0x7d0 + boundedIndex(i, 4) * 12;

export function rgbValue(b: Uint8Array, at: number, firstBit: number): RGB {
  return [getBits(b, at, firstBit, 3), getBits(b, at, firstBit + 3, 3), getBits(b, at, firstBit + 6, 3)];
}

function rgbBits(rgb: RGB) {
  if (rgb.length !== 3 || ![rgb[0], rgb[1], rgb[2]].every(v => Number.isInteger(v) && v >= 0 && v < 8))
    throw new RangeError('Each LED channel must be between 0 and 7.');
  return rgb[0] | rgb[1] << 3 | rgb[2] << 6;
}

export function setRgb(b: Uint8Array, at: number, firstBit: number, rgb: RGB) {
  setBits(b, at, firstBit, 9, rgbBits(rgb));
}

export const channelAt = (b: Uint8Array, led: number) =>
  (b.length === NG_PAIR ? 0x3e : 0x3b0) + boundedIndex(led, 8);

export function channelFlags(b: Uint8Array, led: number) {
  const at = channelAt(b, led);
  return Array.from({ length: 6 }, (_, bit) => {
    const name = ['Red', 'Green', 'Blue'][bit % 3];
    return flag('LED ' + led + ' color ' + (bit < 3 ? 1 : 2) + ' ' + name, at, bit);
  });
}

export function channelMask(b: Uint8Array, led: number, side: 0 | 1) {
  boundedIndex(led, 128);
  return led < 8 ? getBits(b, channelAt(b, led), side * 3, 3) : 7;
}

export function maskColor(rgb: RGB, mask: number): RGB {
  return [mask & 1 ? rgb[0] : 0, mask & 2 ? rgb[1] : 0, mask & 4 ? rgb[2] : 0];
}

export const lightingSettings = [
  computed('Brightness', b => 16 - getBits(b, 0x5e0, 3, 4), (b, n) => setBits(b, 0x5e0, 3, 4, 16 - n), { min: 1, max: 16 }),
  ...chainSettings(false),
];

// Get_LEDEVENT_options selects operand ranges. Profile numbers alone are stored
// minus one. For a cyclic switch, bit 4 lies between the two operands.
const operands: Record<number, [string, number, number]> = {
  0: ['External event', 0, 128], 2: ['Shift', 0, 2], 3: ['Fixed axis', 0, 15],
  5: ['Physical line', 1, 128], 6: ['Virtual line', 1, 128], 7: ['Logical line', 1, 128],
  8: ['Axis', 1, 16], 9: ['MaRS sensor', 1, 8], 11: ['SubShift', 0, 7], 13: ['Bus device', 0, 8],
  14: ['POV number', 1, 4], 16: ['Profile number', 1, 9], 17: ['Cyclic switch', 1, 15],
  18: ['Physical alternate line', 1, 128], 19: ['Virtual alternate line', 1, 128], 20: ['Boolean record', 1, 30],
  21: ['Detent set', 1, 5], 22: ['Detent state', 0, 8], 23: ['Trim axis', 1, 16],
};

function activate(b: Uint8Array, at: number, n: number) {
  if (!LED_EVENT_TYPES[n] || !Number.isInteger(n)) throw new Error('Unknown LED event.');
  const type = ledEventAt(b, 0, at).type;
  setBits(b, at + 3, 0, 4, n & 15);
  setBits(b, at + 3, 5, 1, n >> 4);
  if (type !== n) b[at + 4] = (operands[n]?.[1] ?? 0) - +(n === 16);
}
export function eventSettings(b: Uint8Array, i: number) {
  return eventSettingsAt(b, eventAt(boundedIndex(i, ledCount(b))), b.length === CLASSIC_SIZE ? 8 : 16);
}

export function eventSettingsAt(b: Uint8Array, at: number, axes: 8 | 16 | 32) {
  const type = ledEventAt(b, 0, at).type;
  // Keep the Classic menu to the common low-nibble events. Its profile
  // has no Boolean table, onboard slots or detent sets.
  const choices = axes === 8 ? LED_EVENT_TYPES.slice(0, 16) : LED_EVENT_TYPES;
  const source: Setting[] = [
    computed('Trigger', d => ledEventAt(d, 0, at).type, (d, n) => activate(d, at, n), { choices }),
  ];
  if (operands[type] && choices[type]) {
    const [name, min, limit] = operands[type];
    const max = type === 8 || type === 23 ? axes : type === 14 && axes === 8 ? 2 : limit;
    source.push(type === 2 ? choice(name, at + 4, 0, 8, ['SHIFT1', 'SHIFT2', 'No Shift']) :
      setting(name, at + 4, 0, type === 17 ? 4 : 8, { min, max, offset: +(type === 16) }));
    if (type === 17) source.push(setting('Switch position', at + 4, 5, 3, { offset: 1 }));
  }
  if (![2, 10, 12].includes(type)) source.push(flag('Invert event', at + 3, 4));
  source.push(choice('Alternative color', at + 3, 6, 2, ['None', '1', '2', '3'], { hint: 'Used when the event is inactive' }));
  return { source, effect: [
    setting('LED number', at + 5, 0, 7, { hint: '0 is the system LED' }),
    choice('Light mode', at, 18, 3, LED_MODES.slice(0, 6)),
    choice('Color mode', at, 21, 3, LED_COLOR_MODES.slice(0, 7)),
    flag('External indication', at + 5, 7),
  ] };
}

export function eventTitle(e: LedEvent) {
  const arg = operands[e.type];
  let suffix = '';
  if (arg) {
    if (e.type === 17) suffix = ' ' + (e.param & 15) + ' · position ' + ((e.param >> 5) + 1);
    else if (e.type === 2) suffix = [' 1', ' 2', ' 0'][e.param] ?? '';
    else suffix = ' ' + (e.param + +(e.type === 16));
  }
  return (e.inverted ? 'Invert · ' : '') + e.typeName + suffix;
}

export function newEvent(b: Uint8Array, i: number, clone?: number) {
  const at = eventAt(boundedIndex(i, ledCount(b)));
  if (!ledEvent(b, i).empty) throw new Error('Select an empty rule.');
  if (clone !== undefined) {
    const source = eventAt(boundedIndex(clone, ledCount(b)));
    b.copyWithin(at, source, source + LED_EVENT_SIZE);
  } else {
    activate(b, at, 1);
    setBits(b, at, 18, 3, 1);
    setRgb(b, at, 0, maskColor([3, 3, 3], channelMask(b, 0, 0)));
    setRgb(b, at, 9, maskColor([3, 3, 3], channelMask(b, 0, 1)));
  }
}

export function moveEvent(b: Uint8Array, index: number, target: number) {
  const from = eventAt(boundedIndex(index, ledCount(b))), to = eventAt(boundedIndex(target, ledCount(b)));
  const bytes = b.slice(from, from + LED_EVENT_SIZE);
  if (from < to) b.copyWithin(from, from + LED_EVENT_SIZE, to + LED_EVENT_SIZE);
  else if (from > to) b.copyWithin(to + LED_EVENT_SIZE, to, from);
  b.set(bytes, to);
  if (b.length !== CLASSIC_SIZE) relinkEvents(b, index, target);
}

export function gaugeSettings(i: number) {
  const at = gaugeAt(i);
  return [
    setting('Gauge axis', at, 0, 5, { max: 16, hint: '0 turns the indicator off' }),
    choice('Axis layer', at + 7, 6, 2, ['Normal', 'Logical']),
    choice('Indicator type', at + 8, 0, 3, ['UFS', 'U+', 'U−', 'U±', 'CFS']),
    setting('First serial LED', at + 7, 0, 6, { min: 8 }),
    setting('LED count', at + 6, 2, 6, { min: 1 }),
    setting('Over limit (%)', at + 8, 3, 7, { max: 100 }),
    setting('Center zone (%)', at + 9, 2, 7, { max: 100 }),
    flag('Reverse order', at + 10, 1),
  ];
}

export function createGauge(b: Uint8Array, i: number) {
  const at = gaugeAt(i);
  if (at + 12 > b.length || b.length === NG_PAIR) throw new Error('Axis indicators require XT or XT2.');
  if (!b.subarray(at, at + 12).every(v => !v)) throw new Error('This indicator already contains data.');
  const fields = gaugeSettings(i);
  [1, 0, 0, 8, 8, 90, 4, 0].forEach((v, j) => fields[j].write(b, v));
  const colors: RGB[] = [[0, 3, 6], [0, 5, 1], [6, 3, 0], [7, 0, 0]];
  colors.forEach((color, n) => setRgb(b, at, 5 + n * 9, color));
}

/** Public VKB LEDs_Protocol.pdf. The WebHID transport supplies the 0x59 report ID. */
export function ledFrame(lamps: readonly Lamp[], version: number, reserved = [0, 0]) {
  if (!lamps.length || lamps.length > 30) throw new RangeError('Select between 1 and 30 LEDs.');
  const f = new Uint8Array(FRAME);
  f.set([0xa5, 0x0a, 0, 0, reserved[0], reserved[1], lamps.length]);
  const seen = new Set<number>();
  lamps.forEach(({ led, mode, colorMode, c1, c2 }, i) => {
    const at = 7 + 4 * i;
    boundedIndex(led, 128);
    if (seen.has(led)) throw new Error('Use each LED once in a test.');
    seen.add(led);
    f[at] = led;
    setRgb(f, at + 1, 0, c1);
    setRgb(f, at + 1, 9, c2);
    setBits(f, at + 1, 18, 3, boundedIndex(mode, 6));
    setBits(f, at + 1, 21, 3, boundedIndex(colorMode, 7));
  });
  if (version < 0x2085) setBits(f, 2, 0, 16, crc16(f.subarray(4, 7 + lamps.length * 3)));
  return f;
}

/** A match indicator uses reported signals only. The firmware alone arbitrates the resulting lights. */
export function matchesInput(e: LedEvent, input: import('./input').LiveState | null) {
  if (!input || e.empty) return;
  const n = e.param;
  // An invalid source isn't an idle signal. In particular inversion must
  // never turn an out-of-range line into an "Input active" highlight.
  if (e.type >= 5 && e.type <= 7 && (n < 1 || n > 128) || e.type === 20 && (n < 1 || n > 30) ||
      e.type === 11 && n > 7) return;
  let active: boolean | undefined;
  switch (e.type) {
    case 2:
      if (input.tail && n < 3) active = [input.shift1, input.shift2, !input.shift1 && !input.shift2][n];
      break;
    case 5: if (input.tail) active = input.lines.has(n); break;
    case 6: active = input.after?.has(n); break;
    case 7: active = input.logical?.has(n); break;
    case 11: if (input.tail) active = n ? input.subShifts.includes(n) : !input.subShifts.length; break;
    case 20: active = input.booleans?.has(n); break;
  }
  return active === undefined ? undefined : active !== e.inverted;
}
