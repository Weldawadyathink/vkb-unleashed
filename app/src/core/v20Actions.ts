import { choice, computed, flag, setting, type Setting } from './settings';
import { getBits, setBits } from './schema';

export const actionNames = {
  aux: 'AUX axes', fix: 'Fix axes', trim: 'Trimmer', mini: 'Mini-stick switch',
  hat: 'Micro POV switch', tempo: 'Tempo',
};
type Action = keyof typeof actionNames;

// Form 11 reuses the same 15 bits across two payload bytes. In FA0 the
// timer occupies the last five bits in place of the third axis.
export function axisTargets(x: number, count = 3) {
  return Array.from({ length: count }, (_, i) =>
    setting('Axis ' + (i + 1) + ' index', x, i * 5, 5, { hint: '0 leaves this target off.' }));
}

// These V20 functions have the same three-byte layout on either layer.
// An explicit change of type resets only the payload now shared with a
// different type. Unknown values are otherwise left in the record.
function modeField(at: number, label: string, choices: string[], reset: (d: Uint8Array, mode: number) => void) {
  return computed(label, d => d[at] & 7, (d, n) => {
    if ((d[at] & 7) === n) return;
    reset(d, n);
    d[at] = (d[at] & 0xf8) | n;
  }, { choices });
}

function miniFields(b: Uint8Array, x: number): Setting[] {
  const mode = getBits(b, x, 2, 3);
  const fields = [
    setting('POV number', x, 0, 2, { offset: 1 }),
    computed('Switch by', d => getBits(d, x, 2, 3), (d, n) => {
      if (getBits(d, x, 2, 3) === n) return;
      setBits(d, x, 2, 3, n);
      setBits(d, x, 5, 2, +(n === 4));
    }, { choices: ['Button', 'Button alternate', 'Tempo', 'Shift', 'SubShift', 'Tempo B'] }),
  ];
  if (mode === 1 || mode === 2) fields.push(choice('Short press', x, 5, 2, ['Off', 'Center', 'PosFA3']));
  if (mode === 3) fields.push(setting('Shift number', x, 5, 2, { max: 2 }));
  // The selector is only two bits wide. Do not silently wrap 4 to 0.
  if (mode === 4) fields.push(setting('SubShift number', x, 5, 2, { min: 1 }));
  if (mode === 5) fields.push(computed('Reset axes on short press', d => +!(d[x] & 32),
    (d, v) => setBits(d, x, 5, 2, 1 - v), { toggle: true }));
  if (mode === 1 || mode === 2 || mode === 5) fields.push(flag('Start in POV mode', x, 7));
  return fields;
}

function tempoFields(b: Uint8Array, at: number, line: number) {
  const x = at + 1, y = at + 2, mode = b[at] & 7;
  const fields = [modeField(at, 'Tempo type', ['Tempo 1', 'Tempo 2', 'Tempo S', 'Tempo 3', 'Tempo 3S', 'Tempo 3A'], (d, n) => {
    if ((d[at] & 7) === 4 || n === 4) {
      d[x] = n === 4 ? 0 : Math.min(126, line + 1);
      d[y] = 0;
    }
  })];
  if (mode > 5) return fields;
  if (mode === 4) return [...fields, ...['Short press', 'Long press', 'Double press'].map((name, i) =>
    choice(name, x, i * 2, 2, ['Off', 'S0', 'S1', 'S2']))];
  const action = (i: number) => computed('Action ' + (i + 1), d => getBits(d, y, i * 2, 2), (d, n) => {
    setBits(d, y, i * 2, 2, n);
    const pos = i ? x : y, bit = i ? 0 : 4, width = i ? 7 : 3;
    const max = n === 2 ? 2 : n === 3 ? 7 : 127;
    if (getBits(d, pos, bit, width) >= max) setBits(d, pos, bit, width, 0);
  }, { choices: ['Virtual button', 'Alternate button', 'Shift', 'SubShift'] });
  if (mode === 2) {
    fields.push(action(0));
    const first = b[y] & 3;
    if (first >= 2) fields.push(setting('First modifier', y, 4, 3, { offset: 1, max: first === 2 ? 2 : 7 }),
      flag('Also send first button', x, 7));
    fields.push(action(1));
  }
  const second = mode === 2 ? getBits(b, y, 2, 2) : 0;
  fields.push(setting(second >= 2 ? 'Second modifier' : 'Second button', x, 0, 7,
    { offset: 1, max: second === 2 ? 2 : second === 3 ? 7 : 127 }));
  return fields;
}

export function actionFields(b: Uint8Array, key: Action, at: number, line: number): Setting[] {
  const x = at + 1, y = at + 2, mode = b[at] & 7;
  const alternate = flag('Alternate action', y, 7);
  const axis = setting('Axis', x, 0, 5, { offset: 1 });
  switch (key) {
    case 'mini': return miniFields(b, x);
    case 'hat': return [
      setting('POV number', x, 0, 2, { offset: 1 }),
      choice('Switch by', x, 2, 3, ['Button', 'Cyclic']),
      ...(getBits(b, x, 2, 3) === 1 ? [setting('Cyclic number', x, 5, 2, { offset: 1 })] : []),
    ];
    case 'tempo': return tempoFields(b, at, line);
    case 'aux': {
      const fields = [modeField(at, 'AUX function', ['Swap', 'Remap', 'Switch', 'Invert physical axis', 'Split'],
        d => { d[y] &= 0x8f; })];
      if (mode > 4) return fields;
      fields.push(setting('Source axis', x, 5, 5, { offset: 1 }));
      if (mode !== 3) fields.push(mode === 2 ? computed('Target axis', d => d[y] & 16 ? 0 : (d[x] & 31) + 1, (d, n) => {
        setBits(d, x, 0, 5, Math.max(n - 1, 0));
        setBits(d, y, 4, 1, +!n);
      }, { key: 'aux/' + at, min: 0, max: 32, hint: '0 switches the source off.' })
        : setting('Target axis', x, 0, 5, { offset: 1 }));
      fields.push(setting('Axis count', y, 2, 2, { offset: 1 }));
      if (mode === 2) fields.push(choice('Source when off', y, 5, 1, ['Stop', 'Zero']),
        choice('Target when off', y, 6, 1, ['Stop', 'Zero']));
      return [...fields, alternate];
    }
    case 'fix': {
      const fields = [modeField(at, 'Fix axes mode', ['FA0', 'FA1', 'FA2', 'FA3', 'DR', 'FA5'], (d, n) => {
        if (n === 5 || (d[at] & 7) === 5) { d[x] = 0; d[y] = 0; }
        else if (!n || !(d[at] & 7)) d[y] &= 0x83;
      })];
      if (mode < 5) fields.push(...axisTargets(x, mode === 0 ? 2 : 3));
      if (mode === 0) fields.push(choice('Timer', y, 2, 3, ['Off', '300 ms', '400 ms', '500 ms', '600 ms', '700 ms', '800 ms', '1,000 ms']),
        choice('Timer mode', y, 5, 2, ['Mode 2', 'Mode 3']));
      if (mode === 5) fields.push(axis, setting('Value (%)', y, 0, 7, { max: 100 }),
        choice('Group', x, 5, 2, ['None', '1', '2', '3']));
      if (mode === 1 || mode === 4 || mode === 5) fields.push(alternate);
      return fields;
    }
    case 'trim': {
      const fields = [modeField(at, 'Trimmer function', ['Reset', 'Return', 'Trimmer', 'Auto', 'Set'], d => {
        d[x] = 0; d[y] = 0;
      })];
      if (mode > 4) return fields;
      if (mode < 2) return [...fields, ...[0, 1, 2].map(i =>
        setting('Trim axis ' + (i + 1), x, i * 5, 5, { hint: '0 leaves this slot empty.' }))];
      fields.push(axis, choice('Sign', y, 7, 1, ['+', '−']),
        mode === 4 ? setting('Value (%)', x, 5, 7, { max: 100 }) : setting('Step', x, 5, 7, { offset: 1 }));
      if (mode === 3) fields.push(choice('Rate', y, 4, 3, ['1:1', '1:2', '1:4', '1:8', '2:1', '4:1', '8:1', '16:1']));
      return fields;
    }
  }
}
