import { BLOCK_SIZE, CLASSIC_SIZE, firmwareWord, hatCount, NG_PAIR, NG_RECORD } from './block';
import { setBits } from './schema';
import { boundedIndex, choice, computed, flag, setting, verified, type Setting } from './settings';

const ms = (times: number[]) => times.map(t => t ? t + ' ms' : 'Off');
export const TEMPO = [100, 150, 200, 250, 300, 400, 500, 1000];
const transition = ms([30, 50, 100, 150, 200, 250, 300]);

export const keyboardMode = computed('Virtual keyboard', b => (b[0xb] & 4) ? 1 + (b[0x1c] >> 3 & 1) : 0, (b, n) => {
  setBits(b, 0xb, 2, 1, +(n !== 0));
  if (n) setBits(b, 0x1c, 3, 1, n - 1);
}, { choices: ['Off', 'Classic', 'Modified'], hint: 'Classic supports chords. Modified sends the last key pressed.' });

export const virtualBus = flag('Virtual bus over USB', 0x13, 5, { ...verified, hint: 'Enables additional status reports' });
const externalEncoders = (at: number) => flag('External encoder virtualization', at, 4,
  { hint: 'Use with the virtual bus for MobiFlight encoder events' });
export const virtualEncoders = externalEncoders(0x327);
export const usbSettings = (b: Uint8Array) => [
  ...(b.length === NG_PAIR ? [] : [setting('User profile ID', 0x1b, 0, 8)]),
  setting('Logical buttons', 0x1d, 0, 8, { max: 128 }),
  setting('POV hats', 0x1e, 0, 3, { max: hatCount(b), ...verified }),
  choice('Virtual controllers', 0x1e, 3, 3, ['None', '1', '2', '3']),
  choice('Maximum polling rate (Hz)', 0x1c, 0, 3, ['250', '125', '83', '62', '50', '40', '33', '25']),
  ...(firmwareWord(b) > 0x219d ? [choice('Minimum polling rate (Hz)', 0xf, 0, 2, ['12', '2', '0.5', '0'])] : []),
  setting('Start delay', 0x1a, 0, 2),
  flag('Eco mode', 0xb, 4),
  virtualBus,
  ...(firmwareWord(b) >= 0x2185 ? [b.length === NG_PAIR ? externalEncoders(0x24) : virtualEncoders] : []),
];

export const idSettings = [
  choice('Product ID mode', 0xf, 5, 1, ['Auto', 'Basic']),
  setting('Product ID bias', 0xf, 6, 2),
];

const keyBasics = [
  flag('Logical mapping', 0xb, 3, { hint: 'Enables key mapping on the logical layer' }),
  keyboardMode,
];
const keyInterfaces = [
  flag('Multimedia controls', 0x17, 1, verified),
  flag('System controls', 0x17, 0, { hint: 'May allow a button to sleep or power off the computer' }),
];
const modifierDelay = (at: number) => choice('Modifier delay', at, 0, 4, ms([0, 10, 20, 30, 40, 50, 75, 100]));
export const keySettings = [
  ...keyBasics,
  flag('Extended keys F13–F24', 0x10, 7),
  modifierDelay(0x327),
  ...keyInterfaces,
];
export const ngKeySettings = [...keyBasics, flag('Extended keys F13–F24', 0xe, 2), modifierDelay(0x24), ...keyInterfaces];
export const globalShift = flag('Global Shift', 0x1a, 2);
export const globalSub = flag('Global SubShift', 0x1a, 3);
const pulseTime = [
  choice('Tempo threshold', 0x1a, 4, 3, ms(TEMPO), verified),
  setting('Toggle pulse (ms)', 0x14, 0, 8, verified),
  setting('Encoder pulse (ms)', 0x15, 0, 8),
  setting('Generator pulse (ms)', 0x16, 0, 8, verified),
];
export const ngPulseSettings = [...pulseTime, globalShift, globalSub];
export const pulseSettings = [
  ...pulseTime,
  choice('Generator multiplier', 0xf, 2, 2, ['×1', '×10', '×100']),
  globalShift, globalSub,
];

const trimming = (ng: boolean) => [
  choice('Trim time', ng ? 0x25 : 0x327, ng ? 0 : 5, 3, ms([0, 50, 100, 150, 200, 300, 500, 1000])),
  choice('Trimmer mode', 0x1f, 7, 1, ['Time', 'Rate']),
  choice('Mixing curve', 0xb, 5, 1, ['Linear', 'S-curve']),
  ...(!ng ? [choice('Trimmer auto rate', 0x10, 0, 3, ['1:1', '1:2', '1:4', '1:8', '2:1', '4:1', '8:1', '16:1'])] : []),
  flag('Dynamic filter', 0xb, 6),
  choice('Forced limit mode', ng ? 0x10 : 0xe, 4, 2, ['Static', 'Dynamic', 'Double tap']),
];
export const trimSettings = trimming(false);
export const ngTrimSettings = trimming(true);

/** Control 0x25 has a different meaning in each forced-limit mode.
 * Show the active interpretation without resetting the stored nibble. */
export function trimFields(b: Uint8Array) {
  const ng = b.length === NG_PAIR;
  const at = ng ? 0x10 : 0xe, mode = (b[at] >> 4) & 3;
  const fields = ng ? ngTrimSettings : trimSettings;
  if (mode === 1) return [...fields, setting('Forced limit speed', at, 0, 4, {
    hint: '0 acts like Static. Higher settings require faster movement.',
  })];
  if (mode === 2) return [...fields, setting('Double tap time', at, 0, 4, {
    hint: 'Controller timing value, shared with Dynamic mode. The time unit is unconfirmed.',
  })];
  return fields;
}

const faTransitions = Array.from({ length: 4 }, (_, i) => choice('FA' + i + ' transition', 0x18, 4 + 3 * i, 3, transition));
const rateSettings = [
  choice('Dual rate', 0x13, 2, 3, ['1:2', '1:3', '1:4', '2:3', '3:4']),
  choice('Dual-rate transition', 0x1c, 4, 3, transition),
];
export const ngFixSettings = [...rateSettings, ...faTransitions];
const faRelease = choice('FA0 release', 0x5e0, 0, 3, ms([0, 300, 400, 500, 600, 700, 800, 1000]));
export const fixSettings = [
  flag('Enable fixed axes', 0x13, 1),
  ...rateSettings,
  computed('FA0 mode', b => (b[0x1a] >> 7) | ((b[0xf] & 16) >> 3), (b, n) => {
    setBits(b, 0x1a, 7, 1, n & 1);
    setBits(b, 0xf, 4, 1, n >> 1);
  }, { choices: ['M1', 'M2', 'M3', 'M4'] }),
  faRelease,
  ...faTransitions,
];

export const fixedAxes = (b: Uint8Array) => b.length === CLASSIC_SIZE ? fixSettings.filter(f => f !== faRelease) : fixSettings;

export const MOUSE_MODES = ['Off', 'Relative', 'Absolute', 'Relative + absolute'];
export const mouseSettings = [
  choice('Mouse mode', 0x2a, 0, 2, MOUSE_MODES),
  choice('Activation', 0x2a, 2, 1, ['On/off button', 'Always on']),
  setting('Relative speed', 0x2a, 5, 3),
  setting('Response curve', 0x2c, 0, 4, { max: 8, hint: '0 disables curve binding' }),
  flag('Forced limit', 0x2a, 4),
];
// V20 assigns different control IDs for the optional mouse fields.
export const ngMouseSettings = [
  choice('Mouse mode', 0x34, 0, 2, MOUSE_MODES),
  choice('Activation', 0x34, 2, 1, ['On/off button', 'Always on']),
  setting('Screen width (px)', 0x3a, 0, 12),
  setting('Screen height (px)', 0x3b, 4, 12),
  setting('Point 1 X', 0x37, 0, 12),
  setting('Point 1 Y', 0x38, 4, 12),
];
export const screenSettings = [
  setting('Screen width (px)', 0x30, 0, 12),
  setting('Screen height (px)', 0x31, 4, 12),
  setting('Scale', 0x33, 0, 8, { offset: 1 }),
];

// VKBDevCfg 0.93.89 has seven XY pairs. The first lives with the mouse fields,
// then six pairs fill 0x608–0x619. The next byte is the second logical axis bank.
export const SCREEN_POINTS = 7;
export function pointFields(index: number) {
  boundedIndex(index, SCREEN_POINTS);
  const at = index === 0 ? 0x2d : 0x608 + 3 * (index - 1);
  return [setting('Point ' + (index + 1) + ' X', at, 0, 12), setting('Point ' + (index + 1) + ' Y', at + 1, 4, 12)];
}

export const POV_TYPES = ['Discrete', '4-way hat', '8-way hat', '6-way shifter', 'High resolution', 'Analog', '13-bit axis'];
export const POV_OUTPUTS = ['POV', 'Buttons V', 'Buttons L', 'Numpad', 'Relative mouse', 'Absolute mouse', 'Keyboard'];
// The 2017 editors have one low-resolution type. The 2018–20 editors
// split it in two. Both predate the shifter and the third output bit.
// Restrict the older layouts to the firmware families covered by those tools.
const firstTypes = ['Discrete', '8-way POV', 'Analog', '4-way switch', 'Numpad'];
const earlyTypes = ['Discrete', 'Low resolution', 'High resolution', 'Analog', '13-bit axis'];
const splitTypes = ['Discrete', '4-way hat', '8-way hat', 'High resolution', 'Analog', '13-bit axis'];
const earlyOutputs = POV_OUTPUTS.slice(0, 4);
const mouseOutputs = POV_OUTPUTS.slice(0, 6);
const wasdOutputs = [...mouseOutputs, 'WASD'];
// Output 7 is second in the later standard configurator's menu. Keep the
// wire codes as indices so choosing Buttons V or L retains its original code.
const physicalOutputs = [...POV_OUTPUTS, 'Buttons P'];
const hasPhysicalOutput = (b: Uint8Array) => b.length === BLOCK_SIZE && firmwareWord(b) >= 0x2213;
export const hasHatMouseSource = (b: Uint8Array) =>
  (b.length === BLOCK_SIZE || b.length === NG_PAIR) && firmwareWord(b) >= 0x2225;
const discreteOnly = (b: Uint8Array) => b.length === BLOCK_SIZE && firmwareWord(b) >= 0x2225;
export function povFormat(b: Uint8Array) {
  const fw = firmwareWord(b);
  if (b.length === CLASSIC_SIZE && fw < 0x1830)
    return { layout: 'buttons', types: [], outputs: earlyOutputs, high: 0, split: false, early: false, firstOffset: null };
  if (b.length === CLASSIC_SIZE && fw < 0x1860)
    return { layout: '0.79.99', types: firstTypes, outputs: earlyOutputs, high: 0, split: false, early: false, firstOffset: 0 };
  if (b.length !== NG_PAIR && fw >= 0x1800 && fw <= 0x2000) {
    const early = fw < 0x1890;
    // The 0.81.15 spinner stores its value directly, whereas 0.82.88 subtracts one.
    // Protect both ranges when the profile does not resolve that transition.
    return { layout: early ? '0.81–0.82' : '0.83–0.91', types: early ? earlyTypes : splitTypes,
      outputs: earlyOutputs, high: early ? 2 : 3, split: false, early, firstOffset: fw < 0x1880 ? null : 1 };
  }
  return { layout: 'current', types: POV_TYPES, high: 4, split: true, early: false, firstOffset: 1,
    outputs: hasPhysicalOutput(b) ? physicalOutputs :
      fw > 0x2188 ? POV_OUTPUTS : fw === 0x2188 ? wasdOutputs : mouseOutputs };
}

export const povBase = (i: number) => boundedIndex(i, 4) < 2 ? 0x34 + 4 * i : 0x600 + 4 * (i - 2);
// V20 stores four six-byte records before the axis combination table. Earlier
// formats use four bytes, with the second pair of hats in the extension.
export function hatRecord(b: Uint8Array, index: number) {
  const ng = b.length === NG_PAIR;
  boundedIndex(index, hatCount(b));
  const at = ng ? NG_RECORD + 0x270 + 6 * index : povBase(index);
  return { at, ng, size: ng ? 6 : 4, flags: at + (ng ? 3 : 2), target: at + (ng ? 4 : 3) };
}

export function povType(b: Uint8Array, i: number) {
  const { at } = hatRecord(b, i);
  return (b[at] >> (povFormat(b).layout === '0.79.99' ? 4 : 0)) & 7;
}

export function povOutput(b: Uint8Array, i: number) {
  const { at, ng } = hatRecord(b, i);
  if (ng) return (b[at + 2] >> 2 & 3) | (b[at + 3] & 2) << 1;
  const { layout, split } = povFormat(b);
  if (layout === 'buttons' || (discreteOnly(b) && !(b[at] & 7))) return 0;
  if (layout === '0.79.99') {
    const type = povType(b, i);
    return type === 4 ? 3 : type === 3 ? 1 : 0;
  }
  return b[at + 1] >> 6 | (split ? (b[at + 2] & 32) >> 3 : 0);
}

/** One-based lines reserved by a button-producing hat. For an uncertain starting
 * number, protect the union of the two ranges from automatic assignments. */
export function povButtonRange(b: Uint8Array, i: number) {
  const mode = povOutput(b, i);
  if (mode !== 1 && mode !== 2 && mode !== 7) return;
  const { at, flags, target } = hatRecord(b, i), { layout, early, firstOffset } = povFormat(b);
  const type = b[at] & 7;
  if (mode === 7 && (!hasPhysicalOutput(b) || type >= 4)) return;
  const first = (b[target] & 127) + (firstOffset ?? 0);
  const combined = !!(b[flags] & 64);
  const four = early ? combined : type === 1 || (mode === 7 && type === 2 && combined);
  const count = layout === '0.79.99' || four ? 4 : 8;
  const ambiguous = firstOffset === null;
  return { first, count: count + Number(ambiguous), ambiguous };
}

// 0.79.99 uses a packed axis that crosses the first byte boundary. The
// three-bit axis fields are direct codes. Do not silently map zero to eight.
function firstHatSettings(b: Uint8Array, at: number) {
  const type = choice('POV type', at, 4, 3, firstTypes);
  const main: Setting[] = [type];
  if (type.read(b) === 3) main.push(setting('First button', at + 3, 0, 7, { min: 1 }));
  if (type.read(b) === 4) main.push(choice('Center position', at + 3, 7, 1, ['Numpad 5', 'None']));
  const axes: Setting[] = [choice('Input', at, 2, 1, ['Virtual', 'Physical']), flag('Two axes', at, 3),
    setting('First axis', at, 7, 3, { min: 1 }), flag('Invert first axis', at, 0)];
  if (b[at] & 8) axes.push(setting('Second axis', at + 1, 2, 3, { min: 1 }), flag('Invert second axis', at, 1));
  axes.push(setting('Dead zone (%)', at + 2, 0, 8, { max: 100 }),
    choice('Curve type', at + 1, 5, 3, ['Linear', '1:2', '1:3', '1:4']));
  return { main, axes };
}

export function povSettings(b: Uint8Array, i: number) {
  const { at, flags, target, ng } = hatRecord(b, i);
  const format = povFormat(b);
  if (format.layout === 'buttons') return { main: [] as Setting[], axes: [] as Setting[] };
  if (format.layout === '0.79.99') return firstHatSettings(b, at);
  const mode = povOutput(b, i), type = povType(b, i);
  const writeMode = (d: Uint8Array, n: number) => {
    setBits(d, flags - 1, ng ? 2 : 6, 2, n & 3);
    if (format.split) setBits(d, flags, ng ? 1 : 5, 1, n >> 2);
  };
  const main: Setting[] = [computed('POV type', d => d[at] & 7, (d, n) => {
    const previous = d[at] & 7;
    if (previous === n) return;
    setBits(d, at, 0, 3, n);
    if ((!n || !previous) && discreteOnly(d)) writeMode(d, 0);
    if (n >= format.high) {
      if (!format.early) setBits(d, at, 7, 1, 0);
      writeMode(d, 0);
    }
  }, { choices: format.types })];
  if (type < format.high && (type || !discreteOnly(b))) main.push(computed('Hat output', d => povOutput(d, i), (d, n) => {
    if (povOutput(d, i) === n) return;
    writeMode(d, n);
    // Do not turn an unused first-line marker into six simultaneously held modifiers.
    if (n === 3 && format.split && (d[target] & 127) === 127) d[target] = 128;
    if (n === 6 && (d[target] & 127) > 1) d[target] &= 128;
  }, { choices: format.outputs }));
  main.push(choice('POV activation', flags, ng ? 3 : 7, 1, ['Always', 'On/off button']));
  if (mode === 1 || mode === 2 || (mode === 7 && hasPhysicalOutput(b) && type < format.high)) {
    if (format.firstOffset !== null)
      main.push(setting('First button', target, 0, 7, { offset: format.firstOffset, min: 1 }));
    main.push(format.early ? choice('Button directions', flags, 6, 1, ['8 · Separate', '4 · Combine diagonals']) :
      choice('Diagonal buttons', flags, ng ? 2 : 6, 1, ['Sequential', 'Simultaneous']));
  } else if (mode === 3) {
    main.push(choice('Center position', target, 7, 1, ['Numpad 5', 'None']));
    if (format.split) {
      main.push(choice('Modifier mode', target, 6, 1, ['Ctrl / Shift / Alt', 'Function key']));
      if (b[target] & 64) main.push(setting('Function key', target, 0, 5, { offset: 1, max: 24 }));
      else ['Left Ctrl', 'Left Shift', 'Left Alt', 'Right Ctrl', 'Right Shift', 'Right Alt'].forEach((name, bit) =>
        main.push(flag(name, target, bit)));
    }
  } else if ((mode === 4 || mode === 5) && type > 0 && type < format.high && hasHatMouseSource(b)) {
    main.push(choice('Mouse source', target, 7, 1, ['LA Input', 'PA Normal']));
  } else if (mode === 6 && firmwareWord(b) > 0x2188) main.push(choice('Direction keys', target, 0, 7, ['WASD', 'Arrows']));
  const axes: Setting[] = [setting('Virtual controller', at, 5, 2, { offset: 1 })];
  if (type < format.high) axes.push(flag('Two axes', at, 7));
  const bits = ng ? 5 : 3;
  axes.push(setting('Vertical axis', at + 1, 0, bits, { offset: 1 }), flag('Invert vertical', at, 3));
  if (b[at] & 128) axes.push(setting('Horizontal axis', at + 1, bits, bits, { offset: 1 }));
  axes.push(flag('Invert horizontal', at, 4));
  // 0067A55C tests the split output selector for these two branches, not the POV type.
  const mouse = mode === 4 || mode === 5;
  axes.push(setting('Dead zone (%)', at + 2, ng ? 4 : 0, 4, { offset: format.early ? 0 : 4, scale: mouse ? 1 : 5 }));
  if (format.split || firmwareWord(b) >= 0x1990)
    axes.push(choice('Dead zone shape', flags, ng ? 0 : 4, 1, ['Cross', 'Circle']));
  if (format.split && type >= format.high && type < format.types.length) axes.push(flag('Lock', flags, ng ? 2 : 6));
  return { main, axes };
}

export const hatLayer = (mode: number) => mode === 7 ? 'Physical' : mode === 1 ? 'Virtual' : 'Logical';

export function hatOverlaps(b: Uint8Array, selected?: number) {
  const results: string[] = [];
  const ranges = Array.from({ length: hatCount(b) }, (_, i) => povButtonRange(b, i));
  for (let i = 0; i < ranges.length; i++) {
    const left = ranges[i];
    if (!left || left.ambiguous) continue;
    const mode = povOutput(b, i);
    for (let j = i + 1; j < ranges.length; j++) {
      if (selected !== undefined && selected !== i && selected !== j) continue;
      const right = ranges[j];
      if (!right || right.ambiguous || mode !== povOutput(b, j)) continue;
      const first = Math.max(1, left.first, right.first);
      const last = Math.min(128, left.first + left.count - 1, right.first + right.count - 1);
      if (first > last) continue;
      const span = first === last ? 'line ' + first : 'lines ' + first + '–' + last;
      results.push('Hats ' + (i + 1) + ' and ' + (j + 1) + ' share ' + hatLayer(mode).toLowerCase() + ' ' + span + '.');
    }
  }
  return results;
}

export function povWarnings(b: Uint8Array, i: number) {
  const { ng } = hatRecord(b, i);
  const mode = povOutput(b, i), mouse = b[ng ? 0x34 : 0x2a] & 3;
  const issues: string[] = [];
  if ((mode === 3 || mode === 6) && !(b[0xb] & 4)) issues.push('Enable the virtual keyboard under USB & keys.');
  if ((mode === 4 && !(mouse & 1)) || (mode === 5 && !(mouse & 2))) issues.push('Enable a matching virtual mouse mode.');
  const range = povButtonRange(b, i);
  if (range?.ambiguous) issues.push('Check the first button on this firmware. Both possible line ranges are reserved.');
  else if (range && range.first + range.count > 129) issues.push('The button range extends past line 128.');
  return issues;
}

export function restoreRange(b: Uint8Array, original: Uint8Array, at: number, size: number) {
  if (!Number.isInteger(at) || !Number.isInteger(size) || at < 10 || size < 1 || at + size > Math.min(b.length, original.length))
    throw new RangeError('Invalid settings range.');
  b.set(original.subarray(at, at + size), at);
}
