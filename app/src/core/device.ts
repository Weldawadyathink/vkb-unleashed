import { CLASSIC_SIZE, firmwareWord, hatCount } from './block';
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
export const virtualEncoders = flag('External encoder virtualization', 0x327, 4,
  { hint: 'Use with the virtual bus for MobiFlight encoder events' });
export const usbSettings = (b: Uint8Array) => [
  setting('User profile ID', 0x1b, 0, 8),
  setting('Logical buttons', 0x1d, 0, 8, { max: 128 }),
  setting('POV hats', 0x1e, 0, 3, { max: hatCount(b), ...verified }),
  choice('Virtual controllers', 0x1e, 3, 3, ['None', '1', '2', '3']),
  choice('Maximum polling rate (Hz)', 0x1c, 0, 3, ['250', '125', '83', '62', '50', '40', '33', '25']),
  ...(firmwareWord(b) > 0x219d ? [choice('Minimum polling rate (Hz)', 0xf, 0, 2, ['12', '2', '0.5', '0'])] : []),
  setting('Start delay', 0x1a, 0, 2),
  flag('Eco mode', 0xb, 4),
  virtualBus,
  ...(firmwareWord(b) >= 0x2185 ? [virtualEncoders] : []),
];

export const idSettings = [
  choice('Product ID mode', 0xf, 5, 1, ['Auto', 'Basic']),
  setting('Product ID bias', 0xf, 6, 2),
];

export const keySettings = [
  flag('Logical mapping', 0xb, 3, { hint: 'Enables key mapping on the logical layer' }),
  keyboardMode,
  flag('Extended keys F13–F24', 0x10, 7),
  choice('Modifier delay', 0x327, 0, 4, ms([0, 10, 20, 30, 40, 50, 75, 100])),
  flag('Multimedia controls', 0x17, 1, verified),
  flag('System controls', 0x17, 0, { hint: 'May allow a button to sleep or power off the computer' }),
];
export const globalShift = flag('Global Shift', 0x1a, 2);
export const globalSub = flag('Global SubShift', 0x1a, 3);
export const pulseSettings = [
  choice('Tempo threshold', 0x1a, 4, 3, ms(TEMPO), verified),
  setting('Toggle pulse (ms)', 0x14, 0, 8, verified),
  setting('Encoder pulse (ms)', 0x15, 0, 8),
  setting('Generator pulse (ms)', 0x16, 0, 8, verified),
  choice('Generator multiplier', 0xf, 2, 2, ['×1', '×10', '×100']),
  globalShift, globalSub,
];

export const trimSettings = [
  choice('Trim time', 0x327, 5, 3, ms([0, 50, 100, 150, 200, 300, 500, 1000])),
  choice('Trimmer mode', 0x1f, 7, 1, ['Time', 'Rate']),
  choice('Mixing curve', 0xb, 5, 1, ['Linear', 'S-curve']),
  choice('Trimmer auto rate', 0x10, 0, 3, ['1:1', '1:2', '1:4', '1:8', '2:1', '4:1', '8:1', '16:1']),
  flag('Dynamic filter', 0xb, 6),
  choice('Forced limit mode', 0xe, 4, 2, ['Static', 'Dynamic', 'Double tap']),
];

const faRelease = choice('FA0 release', 0x5e0, 0, 3, ms([0, 300, 400, 500, 600, 700, 800, 1000]));
export const fixSettings = [
  flag('Enable fixed axes', 0x13, 1),
  choice('Dual rate', 0x13, 2, 3, ['1:2', '1:3', '1:4', '2:3', '3:4']),
  choice('Dual-rate transition', 0x1c, 4, 3, transition),
  computed('FA0 mode', b => (b[0x1a] >> 7) | ((b[0xf] & 16) >> 3), (b, n) => {
    setBits(b, 0x1a, 7, 1, n & 1);
    setBits(b, 0xf, 4, 1, n >> 1);
  }, { choices: ['M1', 'M2', 'M3', 'M4'] }),
  faRelease,
  ...Array.from({ length: 4 }, (_, i) => choice('FA' + i + ' transition', 0x18, 4 + 3 * i, 3, transition)),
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
export const povBase = (i: number) => boundedIndex(i, 4) < 2 ? 0x34 + 4 * i : 0x600 + 4 * (i - 2);
export function povOutput(b: Uint8Array, i: number) {
  const at = povBase(i);
  return b[at + 1] >> 6 | (b[at + 2] & 32) >> 3;
}
function writeMode(b: Uint8Array, at: number, n: number) {
  setBits(b, at + 1, 6, 2, n & 3);
  setBits(b, at + 2, 5, 1, n >> 2);
}
export function povSettings(b: Uint8Array, i: number) {
  const at = povBase(i), mode = povOutput(b, i), type = b[at] & 7;
  const main: Setting[] = [computed('POV type', d => d[at] & 7, (d, n) => {
    setBits(d, at, 0, 3, n);
    if (n >= 4) {
      setBits(d, at, 7, 1, 0);
      writeMode(d, at, 0);
    }
  }, { choices: POV_TYPES })];
  if (type < 4) main.push(computed('Hat output', d => povOutput(d, i), (d, n) => {
    writeMode(d, at, n);
    // Do not turn an unused first-line marker into six simultaneously held modifiers.
    if (n === 3 && (d[at + 3] & 127) === 127) d[at + 3] = 128;
    if (n === 6 && (d[at + 3] & 127) > 1) d[at + 3] &= 128;
  }, { choices: firmwareWord(b) > 0x2188 ? POV_OUTPUTS :
    firmwareWord(b) === 0x2188 ? [...POV_OUTPUTS.slice(0, 6), 'WASD'] : POV_OUTPUTS.slice(0, 6) }));
  main.push(choice('POV activation', at + 2, 7, 1, ['Always', 'On/off button']));
  if (mode === 1 || mode === 2) main.push(setting('First button', at + 3, 0, 7, { offset: 1 }),
    choice('Diagonal buttons', at + 2, 6, 1, ['Sequential', 'Simultaneous']));
  else if (mode === 3) {
    main.push(choice('Center position', at + 3, 7, 1, ['Numpad 5', 'None']),
      choice('Modifier mode', at + 3, 6, 1, ['Ctrl / Shift / Alt', 'Function key']));
    if (b[at + 3] & 64) main.push(setting('Function key', at + 3, 0, 5, { offset: 1, max: 24 }));
    else ['Left Ctrl', 'Left Shift', 'Left Alt', 'Right Ctrl', 'Right Shift', 'Right Alt'].forEach((name, bit) =>
      main.push(flag(name, at + 3, bit)));
  } else if (mode === 6 && firmwareWord(b) > 0x2188) main.push(choice('Direction keys', at + 3, 0, 7, ['WASD', 'Arrows']));
  const axes: Setting[] = [setting('Virtual controller', at, 5, 2, { offset: 1 })];
  if (type < 4) axes.push(flag('Two axes', at, 7));
  axes.push(setting('X axis', at + 1, 0, 3, { offset: 1 }));
  if (b[at] & 128) axes.push(setting('Y axis', at + 1, 3, 3, { offset: 1 }));
  axes.push(flag('Invert', at, 4));
  // 0067A55C tests the split output selector for these two branches, not the POV type.
  const mouse = mode === 4 || mode === 5;
  axes.push(setting('Dead zone (%)', at + 2, 0, 4, { offset: 4, scale: mouse ? 1 : 5 }),
    choice('Dead zone shape', at + 2, 4, 1, ['Cross', 'Circle']));
  if (type >= 4) axes.push(flag('Lock', at + 2, 6));
  return { main, axes };
}

export function povWarnings(b: Uint8Array, i: number) {
  const mode = povOutput(b, i), mouse = b[0x2a] & 3;
  const issues: string[] = [];
  if ((mode === 3 || mode === 6) && !(b[0xb] & 4)) issues.push('Enable the virtual keyboard under USB & keys.');
  if ((mode === 4 && !(mouse & 1)) || (mode === 5 && !(mouse & 2))) issues.push('Enable a matching virtual mouse mode.');
  if (mode === 1 || mode === 2) {
    const n = [4, 4, 8, 6][b[povBase(i)] & 7] ?? 1;
    if ((b[povBase(i) + 3] & 127) + n > 128) issues.push('The button range extends past line 128.');
  }
  return issues;
}

export function restoreRange(b: Uint8Array, original: Uint8Array, at: number, size: number) {
  if (!Number.isInteger(at) || !Number.isInteger(size) || at < 10 || size < 1 || at + size > Math.min(b.length, original.length))
    throw new RangeError('Invalid settings range.');
  b.set(original.subarray(at, at + size), at);
}
