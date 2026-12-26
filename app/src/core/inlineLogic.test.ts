import { describe, expect, it } from 'vitest';
import { assignments } from './assignments';
import { editLines } from './buttonGroup';
import { demoBlock } from './mock';
import { assignPhysical, owners, physicalSettings, referencedLines, resetLine } from './physical';
import { changedAssignments } from './review';
import { logicalEntry, physicalEntry, physicalFunction } from './schema';
import { checkValues, field } from './testFields';

const classic = () => demoBlock().slice(0, 1024);
const i = 125, at = physicalEntry(i);
describe('Classic inline logic', () => {
  it('keeps both physical records in the same register and leaves the outputs intact', () => {
    const b = classic(), original = b.slice();
    const use = (n: number) => assignPhysical(b, n, 'inline', true);
    for (let n = 7; n < 128; n += 8) {
      b[physicalEntry(n - 1)] = 0xff; b[physicalEntry(n)] = 0xff;
      expect(() => use(n)).toThrow(/register/);
    }
    b.set(original);
    expect(() => assignPhysical(b, i, 'inline')).toThrow(/both/);
    for (const size of [2048, 4096]) expect(() => assignPhysical(demoBlock().slice(0, size), i, 'inline', true)).toThrow(/table/);
    expect(b).toEqual(original);
    use(i);
    expect(owners(b)[i + 1]).toBe(i);
    expect([...b.subarray(at, at + 4)]).toEqual([32, i, i, 0]);
    expect(() => assignPhysical(b, i + 1, 'button')).toThrow(/preceding/);
    expect(() => editLines(b, original, { op: 'copy', layer: 'physical', first: i, last: i + 1, target: 111, button: 1 })).toThrow(/register/);
    expect(b.subarray(0x20c, 0x30c)).toEqual(original.subarray(0x20c, 0x30c));
    assignPhysical(b, i, 'none');
    expect([...b.subarray(at, at + 4)]).toEqual([127, 255, 255, 255]);
    b[physicalEntry(127)] = 32;
    expect(physicalSettings(b, 127)).toEqual([]);
    expect(physicalFunction(b, 127).detail).toBe('Incomplete');
  });

  it('packs inversion, noncontiguous operation bits, Shift and SubShift inputs', () => {
    const b = classic();
    assignPhysical(b, i, 'inline', true);
    const edit = (label: string, value: number) => field(physicalSettings(b, i), label).write(b, value);
    edit('Boolean operation', 4);
    edit('Invert result', 1);
    edit('Invert operand 1', 1);
    edit('Operand 1 source', 4);
    edit('Shift number', 2);
    edit('Operand 2 source', 2);
    edit('Operand 2 line', 128);
    expect([...b.subarray(at, at + 4)]).toEqual([32, 0xa2, 127, 0x9b]);
    expect(physicalFunction(b, i).detail).toBe('RT');
    expect(referencedLines(b).has(128)).toBe(true);
    edit('Operand 1 source', 5);
    edit('SubShift number', 7);
    expect(b[at + 1]).toBe(0xc6);
    expect(() => edit('SubShift number', 8)).toThrow();
    edit('Boolean operation', 6);
    expect(b[at + 3]).toBe(0xd7);
    expect(() => edit('Operand 2 source', 2)).toThrow();
    edit('Operand 2 destination', 17);
    expect(b[at + 2]).toBe(16);
    edit('Operand 1 source', 2);
    edit('Boolean operation', 5);
    edit('Operand 1 value', 32);
    edit('Operand 2 value', 100);
    expect([...b.subarray(at, at + 4)]).toEqual([32, 159, 99, 0xb6]);
    expect(() => edit('Operand 1 value', 33)).toThrow();
    expect(() => edit('Operand 2 value', 101)).toThrow();
    checkValues(b, physicalSettings(b, i));
  });

  it.each(['inline', 'encoder'] as const)('finds a change in only the second half of %s and allows resetting the owner', kind => {
    const original = classic();
    assignPhysical(original, 124, kind, true);
    const b = original.slice();
    b[physicalEntry(125) + 1] ^= 128;
    expect(assignments(b, original, new Map())[124].changed).toBe(true);
    if (kind === 'inline') expect(changedAssignments(original, b)[0]).toMatchObject({ n: 125, to: 'Boolean · Invert result On' });
    b[logicalEntry(125)] ^= 1;
    resetLine(b, original, 124);
    expect(b[logicalEntry(125)]).not.toBe(original[logicalEntry(125)]);
    expect(assignments(b, original, new Map())[124].changed).toBe(false);
    expect(b.subarray(0, 0x20c)).toEqual(original.subarray(0, 0x20c));
  });
});
