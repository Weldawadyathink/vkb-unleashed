import { latchFields, radioContacts, radioFields, syncFields } from './buttonGroups';
import { addSubShiftRoutes, checkRouteRange, type ButtonRoutes } from './modifierRoutes';
import { NG_PAIR } from './block';
import { actionFields, actionNames, axisTargets } from './v20Actions';
import { outputName } from './outputs';
import { ngAdvanced, ngContact, ngLayer } from './v20';
import { boundedIndex, choice, computed, flag, packed, setting, type Setting } from './settings';

// V20 TForm11 uses three consecutive bytes per contact, independently of
// the XT2 physical/extension tables. Only the first 128 virtual lines are
// addressable in SheetButtonsVirtualCreate. Preserve all remaining storage.
export type NgTable = 'contact' | 'layer';
export const ngFunctionNames = {
  button: 'Momentary button', alt: 'Alternate latch', radio: 'Radio group', shift: 'Shift', sub: 'SubShift',
  subButton: 'ButtonS · SubShift', dependent: 'ButtonD · dependent', buttonX: 'ButtonX · SubShift',
  toggle: 'Toggle', cyclic: 'Cyclic switch', cycleButton: 'ButtonCS · cyclic switch', complement: 'Complementary switch',
  profile: 'Profile switch', curves: 'Switch curves', dz: 'Deadzone switch', relative: 'Relative axes',
  ...actionNames, generator: 'Pulse generator', sync: 'Synchronize', none: 'Line off · OFF', noFunction: 'No function · NoF',
};
export type NgFunction = keyof typeof ngFunctionNames;
const preserved = {
  encoder: 'Encoder · two contacts', continuation: 'Encoder continuation', genF: 'Axis generator',
  storage: 'Axis generator data', virtualShift: 'Virtual SubShift',
  storedComplement: 'Complementary switch · F3', unknown: 'Unrecognized assignment',
};
type FunctionCode = NgFunction | keyof typeof preserved;
export const ngLabel = (key: FunctionCode) => Object.hasOwn(ngFunctionNames, key)
  ? ngFunctionNames[key as NgFunction] : preserved[key as keyof typeof preserved];
const physicalOnly = new Set<NgFunction>(['alt', 'radio', 'shift', 'sub', 'subButton', 'dependent', 'buttonX', 'toggle', 'complement', 'sync', 'noFunction']);
export const ngOptions = (table: NgTable) => (Object.keys(ngFunctionNames) as NgFunction[])
  .filter(k => table === 'contact' || !physicalOnly.has(k));

export function buttonRecord(table: NgTable, index: number) {
  boundedIndex(index, 128);
  if (table === 'contact') return ngContact(index);
  if (table === 'layer') return ngLayer(index);
  throw new Error('Choose a V20 button table.');
}

export function ngFunction(b: Uint8Array, table: NgTable, index: number): FunctionCode {
  if (b.length !== NG_PAIR) throw new Error('Expected a complete V20 record pair.');
  const at = buttonRecord(table, index);
  const type = b[at], data = b[at + 1], sub = type & 7;
  if (table === 'contact' && (index & 1) && b[at - 3] >> 3 === 12) return 'continuation';
  // The second half of an encoder contains arbitrary route data. It never owns a virtual record.
  if (table === 'layer' && b[ngContact(index)] >> 3 === 4 && ngFunction(b, 'contact', index) === 'genF') return 'storage';
  switch (type >> 3) {
    case 0: return 'aux';
    case 1: return 'generator';
    case 2: return 'fix';
    case 3:
      if (sub <= 1) return 'cyclic';
      if (sub === 2) return 'profile';
      if (sub === 3) return 'complement';
      if (sub === 5 || sub === 7) return 'dz';
      if (sub === 6) return 'mini';
      break;
    case 4: return 'genF';
    case 5:
      if (!sub) return 'sync';
      if (sub === 4 || sub === 5) return 'relative';
      if (sub === 7) return 'none';
      break;
    case 6: return 'trim';
    case 7: if (sub === 4) return 'hat'; break;
    case 9:
      if (sub < 3) return 'shift';
      if (sub === 4) return 'sub';
      break;
    case 10: return 'tempo';
    case 11:
      if (sub === 2) return 'toggle';
      if (sub === 4) return data >> 5 === 7 ? 'alt' : 'radio';
      break;
    case 12: return 'encoder';
    case 13: return 'curves';
    case 14: if (!sub && table === 'layer') return 'virtualShift'; break;
    // SetComboSL distinguishes NoF from OFF. The physical editor stores
    // 7F FF FF for NoF. The virtual handler targets physical scratch data
    // on this branch, so never offer to create it in a virtual record.
    case 15: if (sub === 7) return 'noFunction'; break;
    case 30:
      if (sub === 0) return 'subButton';
      if (sub === 1) return 'cycleButton';
      if (sub === 2) return 'buttonX';
      if (sub === 3 && table === 'contact') return 'storedComplement';
      if (sub === 4) return 'dependent';
      break;
    case 31: return 'button';
  }
  return 'unknown';
}

export const ngRadios = (b: Uint8Array) => radioContacts(b, ngContact, i => ngFunction(b, 'contact', i) === 'radio');

export const ngProtected = (key: FunctionCode) =>
  key === 'encoder' || key === 'continuation' || key === 'storage' || key === 'genF';

export function setNgFunction(b: Uint8Array, table: NgTable, index: number, key: NgFunction) {
  const existing = ngFunction(b, table, index);
  if (ngProtected(existing)) throw new Error('This assignment spans records. Keep both records intact.');
  if (!ngOptions(table).includes(key)) throw new Error('This function does not belong to the selected layer.');
  if (existing === key) return;
  // Start selected functions with valid one-based targets, even on the
  // last line. No part of another contact or the global record is reset.
  const defaults: Record<NgFunction, number[]> = {
    button: [table === 'contact' ? 0xfb : 0xf8, index, index],
    alt: [0x5c, 0xff, 0xff], radio: [0x5c, 0, 0xff], shift: [0x49, 3, 0xff], sub: [0x4c, 1, 9],
    subButton: [0xf0, Math.min(index, 126), 1], dependent: [0xf4, index ? 0 : 1, 0xff],
    cycleButton: [0xf1, Math.min(index, 126), 0], buttonX: [0xf2, index, 1], toggle: [0x5a, Math.min(index, 126), 0xff],
    cyclic: [0x18, 1, Math.min(126, index + 1)], complement: [0x1b, index ? 0 : 1, 0],
    profile: [0x1a, 0, 0], curves: [0x68, 0, 0], dz: [0x1f, 0, 0],
    aux: [0, 0, 0], fix: [0x10, 0, 0], trim: [0x30, 0, 0], mini: [0x1e, 0, 0], hat: [0x3c, 0, 0],
    tempo: [0x50, Math.min(126, index + 1), 0],
    relative: [0x2c, 0, 0], generator: [8, 0, 0], sync: [0x28, 2, 0xff], none: [0x2f, 0, 0xff], noFunction: [0x7f, 0xff, 0xff],
  };
  b.set(defaults[key], buttonRecord(table, index));
}

const alternate = (at: number) => flag('Alternate action', at, 7);

export function ngShiftRoute(index: number, bit: 0 | 1) {
  const at = ngContact(index), line = at + 1 + bit;
  const enabled = computed('Use Shift ' + (bit + 1), d => +!(d[at] & (1 << bit)), (d, v) => {
    if (v) {
      d[at] &= ~(1 << bit);
      if (d[line] >= 128) d[line] = index;
    } else d[at] |= 1 << bit;
  }, { toggle: true });
  return { enabled, destination: setting('Shift ' + (bit + 1) + ' destination', line, 0, 8, { offset: 1, max: 128, commitOnBlur: true }) };
}

// VKBDevCfg reads ButtonS, ButtonCS and Toggle as (stored + 1) & 127. For Toggle
// the same addition also precedes the Slave test. A stored 127 or 255
// changes meaning when reopened. Preserve existing bytes until edited.
const shortTarget = (label: string, at: number) => setting(label, at, 0, 7, {
  offset: 1, max: 127, commitOnBlur: true, hint: 'Use 1–127. VKBDevCfg reads target 128 as zero.',
});

/** A virtual function can generate several outputs or none. Stop there
 * instead of assuming that the same-numbered logical action will run. */
export function ngRoutedOutput(b: Uint8Array, index: number) {
  const kind = ngFunction(b, 'layer', index);
  if (ngAdvanced.read(b) && kind !== 'button') return 'Virtual · ' + ngLabel(kind);
  return outputName(b, index);
}

/** V20 uses active-low flags and separate destination bytes for normal
 * buttons. ButtonX carries its own SubShift number and two high Shift bits. */
export function ngButtonRoutes(b: Uint8Array, index: number): ButtonRoutes | undefined {
  const kind = ngFunction(b, 'contact', index);
  if (kind !== 'button' && kind !== 'subButton' && kind !== 'buttonX') return;
  const at = ngContact(index), code = b[at], x = b[at + 1], y = b[at + 2], source = index + 1;
  if (kind === 'button' && (code & 3) === 3) return;
  const map: ButtonRoutes = { source, name: 'Button', records: [], routes: [], issues: [] };
  if (kind === 'button') {
    map.routes.push({ label: 'Normal', line: source, shift: 0 });
    if (!(code & 1)) map.routes.push({ label: 'Shift 1', line: x + 1, shift: 1 });
    if (!(code & 2)) map.routes.push({ label: 'Shift 2', line: y + 1, shift: 2 });
  } else {
    map.name = kind === 'buttonX' ? 'ButtonX' : 'ButtonS';
    map.sub = y & 7;
    if (!map.sub) {
      map.issues.push('Select a SubShift from 1 to 7 to identify the output.');
      return map;
    }
    const first = (x & 127) + 1;
    if (kind === 'subButton' && first === 128) return;
    addSubShiftRoutes(map, first, kind === 'buttonX' ? y >> 6 : 0);
  }
  checkRouteRange(map);
  return map;
}

export function ngButtonWarnings(b: Uint8Array, table: NgTable, index: number): string[] {
  const kind = ngFunction(b, table, index);
  if (table === 'layer') {
    if (kind === 'virtualShift')
      return ['VKBDevCfg has no Virtual SubShift option in the normal menu and may skip this assignment on read. Keep a copy before replacing it.'];
    if (kind === 'noFunction')
      return ['Virtual NoF has an ambiguous layout. VKBDevCfg targets the physical record when selecting NoF here. Use Line off to disable the virtual line.'];
    if (kind === 'sync')
      return ['VKBDevCfg reads Synchronize settings from the physical contact. Check the contact before changing this virtual record.'];
  }
  const short = kind === 'toggle' || kind === 'subButton' || kind === 'cycleButton';
  const routed = table === 'contact' && (kind === 'button' || kind === 'buttonX' || kind === 'subButton');
  if (!routed && !short && kind !== 'cyclic' && kind !== 'shift' && kind !== 'sub' && kind !== 'storedComplement') return [];
  const at = buttonRecord(table, index), x = b[at + 1], y = b[at + 2];
  const warnings = routed ? ngButtonRoutes(b, index)?.issues ?? [] : [];
  if (kind === 'cyclic') {
    if ((y & 127) + (x & 7) + 1 > 128)
      warnings.push('The output range includes button 128 or higher. VKBDevCfg limits cyclic output to button 127.');
    if (b[at] & 1)
      warnings.push('VKBDevCfg can save Reverse but may skip it when reopening. Check the direction before using the switch.');
  }
  if (kind === 'storedComplement')
    warnings.push('F3 stores complementary button ' + ((x & 127) + 1) + ' and switch value ' + (y & 7) +
      '. VKBDevCfg reads and writes this switch number differently. Keep the original record unless you intend to replace it.');
  if (kind === 'cycleButton' && (y & 15) >= 7)
    warnings.push('ButtonCS refers to cyclic switch ' + ((y & 15) + 1) + '. Choose a switch from 1 to 7.');
  if (short && (x & 127) === 127)
    warnings.push(ngFunctionNames[kind] + ' targets 128. VKBDevCfg reads this as zero' + (kind === 'toggle' ? ' and reverses the Slave flag.' : '.'));
  if (kind === 'shift' && !(b[at] & 7) && !(x & 128))
    warnings.push('Shift 0 normally tracks a button. Enable tracking or choose a different shift.');
  if (kind === 'sub' && (x & 0x88) && !(x & 7))
    warnings.push('Choose a SubShift number from 1 to 7 for alternate or tracked operation.');
  return warnings;
}

export function ngButtonFields(b: Uint8Array, table: NgTable, index: number): Setting[] {
  const kind = ngFunction(b, table, index);
  if (!ngOptions(table).includes(kind as NgFunction)) return [];
  const at = buttonRecord(table, index), x = at + 1, y = at + 2;
  switch (kind) {
    case 'aux': case 'fix': case 'trim': case 'mini': case 'hat': case 'tempo':
      return actionFields(b, kind, at, index);
    case 'button':
      if (table !== 'contact') return [];
      return ([0, 1] as const).flatMap(bit => {
        const { enabled, destination } = ngShiftRoute(index, bit);
        return enabled.read(b) ? [enabled, destination] : [enabled];
      });
    case 'shift': {
      const number = computed('Shift number', d => d[at] & 7, (d, n) => {
        d[at] = d[at] & 0xf8 | n;
        if (!n) d[x] |= 128;
      }, { choices: { 1: 'Shift 1', 2: 'Shift 2', 0: 'Shift 0' }, hint: 'Shift 0 always tracks a button.' });
      const mode = choice('Shift mode', x, 0, 2, { 3: 'Momentary', 0: 'Alternate', 1: 'Cyclic' });
      return !number.read(b) && (b[x] & 128) ? [number, mode] : [number, mode, flag('Track as button', x, 7)];
    }
    case 'sub': {
      const options = ['As button', '1', '2', '3', '4', '5', '6', '7'];
      const mode = (label: string, bit: 3 | 7) => computed(label, d => d[x] >> bit & 1, (d, n) => {
        d[x] = d[x] & ~(1 << bit) | n << bit;
        if (n && !(d[x] & 7)) d[x] |= 1;
      }, { ...(bit === 3 ? { choices: ['Momentary', 'Alternate'] } : { toggle: true }),
        hint: !(b[x] & 7) ? 'Enabling this uses SubShift 1 in place of As button.' : undefined });
      const shared = [mode('SubShift mode', 3), mode('Track as button', 7)];
      if (b[x] & 0x88) return [...shared, setting('SubShift number', x, 0, 3, { min: 1,
        hint: 'Other shift routes are stored for momentary use without button tracking.' })];
      return [...shared, choice('Without Shift', x, 0, 3, options),
        choice('With Shift 1', y, 0, 3, options), choice('With Shift 2', y, 3, 3, options)];
    }
    case 'subButton': return [shortTarget('Virtual button', x), setting('SubShift number', y, 0, 3, { min: 1 }),
      choice('SubShift type', y, 7, 1, ['Single', 'Multi'])];
    case 'buttonX': return [setting('Virtual button', x, 0, 7, { offset: 1, commitOnBlur: true }), setting('SubShift number', y, 0, 3, { min: 1 }),
      flag('Use Shift 1', y, 6), flag('Use Shift 2', y, 7)];
    case 'dependent': return [setting('Master button', x, 0, 7, { offset: 1, commitOnBlur: true })];
    case 'radio': return radioFields(x);
    case 'alt': return latchFields(x);
    case 'toggle': return [shortTarget('Toggle button', x), flag('Slave', x, 7)];
    case 'cycleButton': return [shortTarget('First virtual button', x), setting('Cyclic switch', y, 0, 4, { offset: 1, max: 7 })];
    case 'complement': return [setting('Complementary button', x, 0, 7, { offset: 1, commitOnBlur: true }), setting('Switch number', y, 0, 3, { offset: 1 })];
    case 'cyclic': return [
      computed('Switch direction', d => d[at] & 1 ? 2 : d[x] >> 7, (d, n) => {
        d[at] = (d[at] & 0xf8) | +(n === 2);
        d[x] = (d[x] & 0x7f) | (+(n === 1) << 7);
      }, { choices: ['Up', 'Down', 'Reverse'] }),
      setting('Positions', x, 0, 3, { offset: 1, min: 2, max: Math.max(2, Math.min(8, 128 - (b[y] & 127))),
        hint: 'Move the first button lower to make room for more positions.' }),
      setting('Switch ID', x, 3, 4, { max: 9 }),
      setting('First virtual button', y, 0, 7, { max: 127 - (b[x] & 7), commitOnBlur: true,
        hint: '0 disables output. The last button can be at most 127.' }), flag('Static output', y, 7),
    ];
    case 'profile': return [setting('Profile number', x, 0, 4, { offset: 1, max: 9 }), alternate(y)];
    case 'curves': {
      const mode = computed('Curve mode', d => d[at] & 3, (d, n) => {
        if ((d[at] & 3) === n) return;
        d[at] = (d[at] & 0xfc) | n;
        d[x] = d[y] = 0;
      }, { choices: ['Crv1', 'Crv2'], hint: 'Changing mode clears the switch targets.' });
      if (mode.read(b) > 1) return [mode];
      const targets = mode.read(b) === 0 ? axisTargets(x) :
        [x, y].flatMap((p, n) => [setting('Axis ' + (n + 1) + ' index', p, 0, 5, { hint: '0 leaves this target off.' }),
          setting('Curve ' + (n + 1), p, 5, 3, { offset: 1 })]);
      return [mode, flag('Alternate action', at, 2), ...targets];
    }
    case 'dz': {
      const mode = choice('Deadzone selection', at, 0, 3, { 7: 'By mask', 5: 'By number' });
      return [mode, ...axisTargets(x), alternate(y)];
    }
    case 'relative': return [choice('Relative function', at, 0, 3, { 4: 'Reset', 5: 'Set value' }), ...axisTargets(x)];
    case 'generator': {
      const mode = b[at] & 7, bits = mode === 4 || mode === 5 ? 6 : 7;
      const value = packed('Generator value', x, 0, bits, { min: 1 });
      const kind = computed('Pulse mode', d => d[at] & 7, (d, v) => {
        if ((d[at] & 7) === v) return;
        d[at] = d[at] & 0xf8 | v;
        d[x] = 0;
      }, { choices: ['G1', 'G8', 'GT', 'GT+', 'GTR', 'GTR2', 'GTE', 'GTE+'], hint: 'Changing mode resets the value and multiplier.' });
      return [kind, value, packed('Multiplier', x, bits, 8 - bits, {
        choices: bits === 6 ? ['1×', '10×', '100×', '1,000×'] : ['1×', '10×'],
      })];
    }
    case 'sync': return syncFields(b, x);
    default: return [];
  }
}
