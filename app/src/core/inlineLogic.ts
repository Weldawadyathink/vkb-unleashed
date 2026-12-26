import { CLASSIC_SIZE } from './block';
import { inlineOperation, inlineOperators, physicalEntry, setBits } from './schema';
import { computed, flag, setting, type Setting } from './settings';

// TForm10::Logic_OP_Change. Classic uses the following contact's physical
// bytes for the second operand and flags. The independent output stays intact.
function source(b: Uint8Array, flags: number, n: number) {
  const type = (b[flags] >> (2 * n)) & 3;
  if (type !== 3) return type;
  return type + ((b[flags - 2 + n] & 127) >> 5);
}

const sources = ['Physical', 'Virtual', 'Logical', 'Off', 'Shift', 'SubShift'];

export function inlineFields(b: Uint8Array, i: number): Setting[] {
  if (b.length !== CLASSIC_SIZE || i < 0 || i >= 127 || (i & 7) === 7) return [];
  const flags = physicalEntry(i) + 3;
  const op = inlineOperation(b[flags]);
  const fields = [computed('Boolean operation', d => inlineOperation(d[flags]), (d, value) => {
    d[flags] = (d[flags] & 0x8f) | ((value & 3) << 5) | ((value & 4) << 2);
    // JMP routes its second operand to a physical or virtual line.
    if (value === 6 && source(d, flags, 1) > 1) setBits(d, flags, 2, 2, 1);
  }, { choices: inlineOperators }), flag('Invert result', flags, 7)];
  for (const n of [0, 1]) {
    const at = flags - 2 + n, input = source(b, flags, n);
    const name = 'Operand ' + (n + 1);
    fields.push(computed(name + ' source', d => source(d, flags, n), (d, value) => {
      const previous = source(d, flags, n);
      setBits(d, flags, 2 * n, 2, Math.min(value, 3));
      if (value >= 3) d[at] = (d[at] & 128) | ((value - 3) << 5);
      else if (previous >= 3) d[at] &= 128;
    }, { choices: n ? sources.slice(0, op === 6 ? 2 : 4) : sources }));
    if (input < 3) {
      const label = op === 5 ? ' value' : op === 6 && n ? ' destination' : ' line';
      fields.push(setting(name + label, at, 0, 7, { offset: 1, max: op === 5 ? (n ? 100 : 32) : 128 }));
    } else if (!n && input === 4) fields.push(setting('Shift number', at, 0, 2, { max: 2 }));
    else if (!n && input === 5) fields.push(setting('SubShift number', at, 0, 3, { offset: 1, max: 7 }));
    fields.push(flag('Invert operand ' + (n + 1), at, 7));
  }
  return fields;
}
