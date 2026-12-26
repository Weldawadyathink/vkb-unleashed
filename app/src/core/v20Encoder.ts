import { getBits, setBits } from './schema';
import { boundedIndex, choice, computed, packed, setting, type Setting } from './settings';
import { ngContact } from './v20';
import { buttonRecord, ngFunction, ngProtected } from './v20Buttons';

// Rotary encoders consume an aligned pair of three-byte physical records.
// The continuation holds a third destination and shared source / axis bits.
export function encoderPair(b: Uint8Array, line: number) {
  const first = ngFunction(b, 'contact', line);
  if (line & 1) return 'blocked';
  const second = ngFunction(b, 'contact', line + 1);
  if (first === 'encoder' && second === 'continuation') return 'encoder';
  return ngProtected(first) || ngProtected(second) ? 'blocked' : 'available';
}

function requirePair(b: Uint8Array, line: number) {
  if (encoderPair(b, line) !== 'encoder') throw new Error('Select the first contact of an encoder pair.');
  return ngContact(line);
}

export function createEncoder(b: Uint8Array, line: number) {
  if (encoderPair(b, line) !== 'available') throw new Error('Choose two available contacts starting on an odd number.');
  const initial = Math.min(line, 125);
  b.set([0x61, initial, initial, initial, 0, 0], ngContact(line));
}

export function splitEncoder(b: Uint8Array, line: number) {
  const at = requirePair(b, line);
  b.set([0xfb, line, line, 0xfb, line + 1, line + 1], at);
}

export function restoreEncoderPair(b: Uint8Array, line: number, original: Uint8Array) {
  if (encoderPair(b, line) === 'blocked' || encoderPair(original, line) === 'blocked')
    throw new Error('Cannot replace shared data with a pair of contacts.');
  const at = ngContact(line);
  b.set(original.subarray(at, at + 6), at);
}

const upper = (slot: number) => 4 - slot * 2;
const trimmer = (b: Uint8Array, at: number, slot: number) => !!((b[at + 1 + slot] + 1) & 128);
const highAxis = (b: Uint8Array, at: number, slot: number) => getBits(b, at + 4, upper(slot), 2);

function sameRoute(b: Uint8Array, at: number, slot: number) {
  return b[at + 1 + slot] === b[at + 1] &&
    (!trimmer(b, at, 0) || highAxis(b, at, slot) === highAxis(b, at, 0));
}

function copyRoute(b: Uint8Array, at: number, slot: number) {
  b[at + 1 + slot] = b[at + 1];
  setBits(b, at + 4, upper(slot), 2, highAxis(b, at, 0));
}

export function followNormal(b: Uint8Array, line: number, slot: number) {
  if (boundedIndex(slot, 3) === 0) throw new Error('Choose a modifier destination.');
  copyRoute(b, requirePair(b, line), slot);
}

export function encoderSettings(b: Uint8Array, line: number): Setting[] {
  const at = requirePair(b, line);
  const source = at + 4, data = at + 5, mode = b[source] >> 6;
  const fields = [
    choice('Encoder type', at, 0, 3, ['Virtual', 'Advanced', '1/4', '2/4', '4/4']),
    choice('Modifier source', source, 6, 2, ['Shift', 'SubShift', 'Cyclic switch', 'Virtual button']),
  ];
  if (mode === 1) for (const slot of [1, 2]) {
    const bit = 3 * (slot - 1);
    fields.push(computed('SubShift ' + slot + ' source', d => getBits(d, data, bit, 3), (d, n) => {
      setBits(d, data, bit, 3, n);
      if (!n) copyRoute(d, at, slot);
    }, { key: 'encoder/' + data + '/' + slot, min: 0, max: 7, hint: '0 uses the normal output.' }));
  }
  if (mode === 2) fields.push(setting('Cyclic switch ID', data, 0, 7, { offset: 1, max: 15 }));
  if (mode === 3) fields.push(setting('First source button', data, 0, 7, { offset: 1, max: 127,
    hint: 'The next virtual button selects the second modifier.' }));
  return fields;
}

export function encoderRoute(b: Uint8Array, line: number, slot: number) {
  boundedIndex(slot, 3);
  const at = requirePair(b, line), dest = at + 1 + slot;
  const mode = b[at + 4] >> 6, source = b[at + 5] & 127;
  const subShift = slot ? getBits(b, at + 5, 3 * (slot - 1), 3) : 0;
  const name = !slot ? 'Normal' : ['Shift ' + slot, subShift ? 'SubShift ' + subShift : 'Unused',
    'Position ' + (slot + 1), 'Virtual button ' + (source + slot)][mode];
  const prefix = !slot ? 'Normal ' : 'Modifier ' + slot + ' ';
  const useTrim = trimmer(b, at, slot);
  const fields: Setting[] = [
    computed(prefix + 'output', d => +trimmer(d, at, slot), (d, n) => {
      if (n === +trimmer(d, at, slot)) return;
      d[dest] = n ? 0x7f : Math.min(125, line);
      if (n) setBits(d, at + 4, upper(slot), 2, 0);
    }, { choices: ['Button pair', 'Axis trimmer'] }),
  ];
  if (useTrim) fields.push(computed(prefix + 'axis', d =>
    1 + ((d[dest] + 1) & 7) + 8 * highAxis(d, at, slot), (d, n) => {
      d[dest] = (((d[dest] + 1) & 0xf8) | ((n - 1) & 7)) - 1;
      setBits(d, at + 4, upper(slot), 2, (n - 1) >> 3);
    }, { key: 'trim/' + dest, min: 1, max: 32 }),
    packed(prefix + 'multiplier index', dest, 3, 4));
  else fields.push(packed(prefix + 'first button', dest, 0, 7, { min: 1, max: 126 }));
  const inactive = !!slot && mode === 1 && !subShift;
  const buttons = (b[dest] + 1) & 127;
  return { name, inactive, matches: sameRoute(b, at, slot), useTrim, buttons,
    fields: inactive ? [] : fields.map(def => ({ ...def,
      commitOnBlur: !def.choices && (def.max ?? 0) >= 10,
      write(d: Uint8Array, n: number) {
        requirePair(d, line);
        // Shift and virtual routes inherit when identical. Cyclic positions
        // remain independent, even if two happen to have the same value.
        const linked = slot ? [] : [1, 2].filter(i => mode === 1
          ? !getBits(d, at + 5, 3 * (i - 1), 3) : mode !== 2 && sameRoute(d, at, i));
        def.write(d, n);
        for (const i of linked) copyRoute(d, at, i);
      },
    })) };
}

export function encoderWarnings(b: Uint8Array, line: number) {
  const at = requirePair(b, line), mode = b[at + 4] >> 6, source = (b[at + 5] & 127) + 1;
  const results: string[] = [];
  if (mode === 2) {
    const matches: number[] = [];
    for (const table of ['contact', 'layer'] as const) for (let i = 0; i < 128; i++) {
      const pos = buttonRecord(table, i) + 1;
      if (ngFunction(b, table, i) === 'cyclic' && ((b[pos] >> 3) & 15) === source) matches.push((b[pos] & 7) + 1);
    }
    if (!matches.some(n => n === 2 || n === 3))
      results.push('No two or three-position cyclic switch with ID ' + source + ' was found.');
  }
  if (mode === 3 && source > 127) results.push('The second source would extend past virtual button 128.');
  if (mode === 1 && (b[at + 5] & 7) && (b[at + 5] & 7) === ((b[at + 5] >> 3) & 7))
    results.push('Both modifiers use the same SubShift.');
  return results;
}
