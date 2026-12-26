import { CLASSIC_SIZE, firmwareWord, hatCount, NG_PAIR, NG_RECORD } from './block';
import { logicalEntry, setLogical, type Confidence } from './schema';
import { boundedIndex, choice, computed, packed, setting, verified, type Setting } from './settings';

export const outputLabels = {
  auto: 'Auto · same as line', button: 'Joystick button', hat: 'Hat direction', key: 'Keyboard shortcut',
  mouse: 'Mouse', macro: 'Macro', system: 'System control', media: 'Multimedia', audio: 'Audio',
  app: 'Application', void: 'Void', none: 'No function',
};
export type Output = keyof typeof outputLabels;
const codes = { hat: 0x74, macro: 0x76, mouse: 0x77, system: 0x78, media: 0x79, audio: 0x7a, app: 0x7b, void: 0x7c, none: 0x7f };
const codeNames = new Map<number, Output>(Object.entries(codes).map(([k, v]) => [v, k as Output]));
export const MODS = ['Left Ctrl', 'Left Shift', 'Left Alt', 'Left GUI', 'Right Ctrl', 'Right Shift', 'Right Alt', 'Right GUI'];
const modifierCodes = ['ControlLeft', 'ShiftLeft', 'AltLeft', 'MetaLeft', 'ControlRight', 'ShiftRight', 'AltRight', 'MetaRight'];
export const DIRECTIONS = ['Up', 'Up right', 'Right', 'Down right', 'Down', 'Down left', 'Left', 'Up left'];
export const MEDIA = {
  system: ['Power down', 'Sleep', 'Wake up', 'Context menu', 'Main menu', 'Application menu', 'Menu help', 'Exit menu', 'Select',
    'Right', 'Left', 'Up', 'Down', 'Cold restart', 'Warm restart'],
  media: ['Play', 'Pause', 'Record', 'Fast forward', 'Rewind', 'Next track', 'Previous track', 'Stop', 'Eject',
    'Shuffle', 'Stop / eject', 'Play / pause', 'Play / skip'],
  audio: ['Mute', 'Volume up', 'Volume down', 'Balance right', 'Balance left', 'Bass up', 'Bass down', 'Treble up', 'Treble down'],
  app: ['Launch settings', 'Programmable buttons', 'Consumer controls', 'Word processor', 'Text editor', 'Spreadsheet', 'Graphics editor',
    'Presentation', 'Database', 'Email', 'News', 'Voicemail', 'Contacts', 'Calendar', 'Projects', 'Journal', 'Finance', 'Calculator',
    'Media player', 'File browser', 'Network browser', 'Web browser', 'Network connection', 'Conferencing', 'Chat', 'Dialer',
    'Sign in', 'Sign out', 'Toggle sign in', 'Lock screen', 'Control panel', 'Run', 'Task manager', 'Switch application', 'Next application',
    'Previous application', 'End task', 'Help', 'Documents'],
};
const sequence = (count: number, prefix: string, start = 1) => Array.from({ length: count }, (_, i) => prefix + (start + i));
// USB HID keyboard usages 0x04–0x73. Matching KeyboardEvent.code keeps physical keys independent of layout.
const keyCodes = [
  ...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', l => 'Key' + l), ...Array.from('1234567890', n => 'Digit' + n),
  'Enter', 'Escape', 'Backspace', 'Tab', 'Space', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'IntlHash',
  'Semicolon', 'Quote', 'Backquote', 'Comma', 'Period', 'Slash', 'CapsLock', ...sequence(12, 'F'),
  'PrintScreen', 'ScrollLock', 'Pause', 'Insert', 'Home', 'PageUp', 'Delete', 'End', 'PageDown',
  'ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'NumLock', 'NumpadDivide', 'NumpadMultiply', 'NumpadSubtract',
  'NumpadAdd', 'NumpadEnter', ...sequence(9, 'Numpad'), 'Numpad0', 'NumpadDecimal', 'IntlBackslash', 'ContextMenu', 'Power',
  'NumpadEqual', ...sequence(12, 'F', 13),
];

export const keyName = (usage: number) => {
  const code = keyCodes[usage - 4];
  return code ? code.replace(/^(Key|Digit)/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2') : 'Usage ' + usage;
};
export const keyboardChoices = (extended = true) => Object.fromEntries(keyCodes
  .slice(0, extended ? keyCodes.length : 100).map((_, i) => [i + 4, keyName(i + 4)]));
export const modifierIndex = (code: string) => modifierCodes.indexOf(code);

/** An already held modifier might have no keydown event in this window. Preserve a
 * known left/right side and default to the left side only while the flag is present. */
export function heldModifiers(held: number, e: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>) {
  return [e.ctrlKey, e.shiftKey, e.altKey, e.metaKey].reduce((value, down, n) =>
    down ? value | ((held & (17 << n)) || (1 << n)) : value, 0);
}
export const usageForKey = (code: string) => keyCodes.includes(code) ? keyCodes.indexOf(code) + 4 : null;

/** The same logical entry has different addresses in a standard profile
 * and a V20 record pair. Never address the V20 controller record as output. */
export const ngOutput = (i: number) => NG_RECORD + 0x6c0 + boundedIndex(i, 128) * 2;
export const outputAddress = (profile: Uint8Array, i: number) => profile.length === NG_PAIR
  ? ngOutput(i) : logicalEntry(boundedIndex(i, 128));
export const extendedKeys = (profile: Uint8Array) => profile.length === NG_PAIR
  ? !!(profile[0xe] & 4) : !!(profile[0x10] & 128);
export const lineMacro = (profile: Uint8Array, i: number) => {
  const at = outputAddress(profile, i);
  return outputAt(profile, at) === 'macro' ? ((profile[at + 1] + 1) & 127) - 1 : undefined;
};

export function outputOf(b: Uint8Array, i: number): Output | 'unknown' {
  return outputAt(b, outputAddress(b, i));
}

/** Both a logical line and a macro step hold a two-byte output. */
export function outputAt(b: Uint8Array, at: number): Output | 'unknown' {
  boundedIndex(at, b.length - 1);
  const lo = b[at];
  if (lo === 0xff) return b[at + 1] === 0xff ? 'auto' : 'unknown';
  if (lo & 128) return 'button';
  if (lo >= 3 && lo < 0x73) return 'key';
  return codeNames.get(lo) ?? 'unknown';
}

export function outputConfidence(kind: Output): Confidence {
  return ['auto', 'button', 'hat', 'void', 'none'].includes(kind) ? 'verified' : 'static';
}

export function assignOutput(b: Uint8Array, i: number, kind: Output) {
  const at = outputAddress(b, i);
  if (!Object.hasOwn(outputLabels, kind)) throw new Error('Unknown output function.');
  if (outputOf(b, i) === kind) return;
  if (b.length !== NG_PAIR && (kind === 'auto' || kind === 'none' || kind === 'button')) return setLogical(b, i, kind, Math.min(i + 1, 127));
  setOutputAt(b, at, kind);
}

export function setOutputAt(b: Uint8Array, at: number, kind: Output) {
  if (!Object.hasOwn(outputLabels, kind)) throw new Error('Unknown output function.');
  if (outputAt(b, at) === kind) return;
  if (kind === 'auto') b.set([255, 255], at);
  else if (kind === 'button') b.set([0x80, 255], at);
  else if (kind === 'key') b.set([3, 255], at);
  else b.set([codes[kind], kind === 'hat' || kind === 'mouse' || kind === 'none' ? 255 : 0], at);
}

export const maxMacro = (block: Uint8Array) => firmwareWord(block) >= 0x2000 ? 118 : 32;

export function keyboardShortcut(b: Uint8Array, i: number, usage: number, mods: number) {
  shortcutAt(b, outputAddress(b, i), usage, mods, extendedKeys(b));
}

export function shortcutAt(b: Uint8Array, at: number, usage: number, mods: number, extended: boolean) {
  boundedIndex(at, b.length - 1);
  if (!Number.isInteger(usage) || usage < 4 || usage > 115 || !Number.isInteger(mods) || mods < 0 || mods > 255)
    throw new Error('Unsupported keyboard shortcut.');
  if (usage > 103 && !extended) throw new Error('Enable extended keys for F13–F24 in Device settings first.');
  b.set([usage - 1, (mods - 1) & 255], at);
}

export function fieldsForOutput(b: Uint8Array, i: number): Setting[] {
  return outputFieldsAt(b, outputAddress(b, i), b);
}

export function outputFieldsAt(b: Uint8Array, at: number, profile?: Uint8Array): Setting[] {
  const hi = at + 1;
  const kind = outputAt(b, at);
  const v = (b[hi] + 1) & 255;
  switch (kind) {
    case 'button': return [
      setting('Joystick button', at, 0, 7, { offset: 1, max: 127, commitOnBlur: true, hint: '1–127. Button 128 requires Auto on line 128.', ...verified }),
      packed('Second button', hi, 0, 8, { max: 127, commitOnBlur: true, hint: '1–127, or 0 for a single button', ...verified }),
    ];
    case 'key': return [
      computed('Key', d => d[at] + 1, (d, n) => { d[at] = n - 1; }, { choices: keyboardChoices(!profile || extendedKeys(profile)), key: 'key-' + at }),
      ...MODS.map((m, bit) => packed(m, hi, bit, 1, { toggle: true })),
    ];
    case 'hat': return [
      packed('Hat number', hi, 6, 2, { offset: 1, max: profile ? hatCount(profile) : 4, ...verified }),
      packed('Direction', hi, 0, 3, { choices: DIRECTIONS, ...verified }),
      packed('Virtual controller', hi, 3, 3, { offset: 1 }),
    ];
    case 'macro': return [packed('Macro number', hi, 0, 7, { min: 1, max: profile ? maxMacro(profile) : 118, commitOnBlur: true }), packed('Repeat while held', hi, 7, 1, { toggle: true })];
    case 'mouse': return [
      computed('Mouse action', d => (d[hi] + 1) >> 7 & 1, (d, n) => { d[hi] = n ? 0xbf : 0xff; }, { choices: ['Button or point', 'Scroll wheel'] }),
      ...(v & 128 ? [
        packed('Wheel direction', hi, 6, 1, { choices: ['Down', 'Up'] }),
        packed('Repeat delay (ms)', hi, 4, 2, { offset: 1, scale: 100 }),
        packed('Wheel speed', hi, 0, 3, { offset: 1 }),
      ] : [
        packed('Mouse button', hi, 0, 3, { choices: ['Left', 'Right', 'Middle', 'Button 4', 'Button 5', 'Toggle mouse', 'Set screen point'] }),
        ...((v & 7) === 6 ? [packed('Screen point', hi, 3, 3, { offset: 1, max: profile?.length === CLASSIC_SIZE ? 1 : 7 })] : []),
      ]),
    ];
    case 'app': case 'audio': case 'system': case 'media': return [choice('Command', hi, 0, 8, MEDIA[kind])];
    default: return [];
  }
}

export function outputName(b: Uint8Array, i: number) {
  return outputNameAt(b, outputAddress(b, i), 'Auto · ' + (i + 1));
}

export function outputNameAt(b: Uint8Array, at: number, fallback = 'Empty') {
  const kind = outputAt(b, at);
  const v = b[at + 1] + 1 & 255;
  switch (kind) {
    case 'auto': return fallback;
    case 'button': return 'Button ' + ((b[at] & 127) + 1) + (v ? ' + ' + v : '');
    case 'hat': return 'Hat ' + ((v >> 6) + 1) + ' · ' + DIRECTIONS[v & 7];
    case 'key': return [...MODS.filter((_, index) => v & 1 << index), keyName(b[at] + 1)].join(' + ');
    case 'macro': return 'Macro ' + (v & 127) + (v & 128 ? ' · repeat' : '');
    case 'mouse': return v & 128 ? 'Wheel ' + (v & 64 ? 'up' : 'down') :
      ['Left click', 'Right click', 'Middle click', 'Mouse 4', 'Mouse 5', 'Toggle mouse', 'Screen point'][(v & 7)] ?? 'Mouse';
    case 'system': case 'media': case 'audio': case 'app': return MEDIA[kind][b[at + 1]] ?? outputLabels[kind];
    case 'unknown': return 'Stored output 0x' + b[at].toString(16);
    default: return outputLabels[kind];
  }
}
