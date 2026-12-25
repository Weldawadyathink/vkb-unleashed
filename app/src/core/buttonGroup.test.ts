import { describe, expect, it } from 'vitest';
import { profileSizes, withFixedCrc } from './block';
import { editLines, numberOutputs, type GroupEdit } from './buttonGroup';
import { demoBlock } from './mock';
import { outputName } from './outputs';
import { extensionEntry, hasExtension, owners, physicalOf } from './physical';
import { logicalEntry, physicalEntry } from './schema';

const edit: GroupEdit = { op: 'copy', layer: 'logical', first: 8, last: 10, target: 9, button: 65 };
const outputs = (b: Uint8Array, ...indices: number[]) => indices.map(n => outputName(b, n));

describe.each(profileSizes)('button range in a %i-byte profile', size => {
  const b = withFixedCrc(demoBlock().slice(0, size));
  it('handles overlapping copies and moves in both directions without corrupting the source', () => {
    const source = b.slice();
    for (const target of [7, 9]) {
      for (const op of ['copy', 'move'] as const) {
        const d = editLines(b, b, { ...edit, op, target });
        expect(outputs(d, target, target + 1, target + 2)).toEqual(outputs(b, 8, 9, 10));
        const outside = target === 7 ? 10 : 8;
        expect(outputName(d, outside)).toBe(op === 'move' ? 'No function' : outputName(b, outside));
        expect(d.subarray(0, logicalEntry(0))).toEqual(b.subarray(0, logicalEntry(0)));
        expect(d.subarray(0x30c)).toEqual(b.subarray(0x30c));
      }
    }
    expect(b).toEqual(source);
  });

  it('keeps paired physical functions, extensions and logical records distinct through swaps', () => {
    const local = b.slice();
    if (hasExtension(local)) local.set([1, 2, 3, 4], extensionEntry(0));
    const swap: GroupEdit = { ...edit, op: 'swap', layer: 'both', first: 0, last: 1, target: 8 };
    const d = editLines(local, b, swap);
    expect(physicalOf(d, 8)).toBe('encoder');
    expect(owners(d)[9]).toBe(8);
    expect(outputs(d, 0, 1, 8, 9)).toEqual(outputs(local, 8, 9, 0, 1));
    if (hasExtension(local)) expect([...d.slice(extensionEntry(8), extensionEntry(10))]).toEqual([1, 2, 3, 4]);
    expect(editLines(d, b, swap)).toEqual(local);
    const cleared = editLines(d, b, { ...swap, op: 'disable', layer: 'physical', first: 8, last: 9 });
    expect(physicalOf(cleared, 8)).toBe('none');
    expect(owners(cleared)[9]).toBe(9);
    expect(outputs(cleared, 8, 9)).toEqual(outputs(d, 8, 9));
    expect(editLines(cleared, b, { ...swap, op: 'restore', first: 0, last: 9 })).toEqual(b);
  });

  it('checks both pairs, range bounds and encoder alignment before changing either layer', () => {
    const check = (change: Partial<GroupEdit>) => () => editLines(b, b, { ...edit, layer: 'both', ...change });
    expect(check({ first: 1 })).toThrow(/Include line 1/);
    expect(check({ first: 0, last: 0 })).toThrow(/following/);
    expect(check({ target: 1 })).toThrow(/Include line 1/);
    expect(check({ first: 0, last: 1, target: 5 })).toThrow(/odd-numbered/);
    expect(check({ op: 'swap', target: 0, first: 9 })).toThrow();
    expect(check({ op: 'swap' })).toThrow(/overlapping/);
    expect(check({ target: 126 })).toThrow(/128/);
    expect(check({ first: 9, last: 8 })).toThrow(/last line/);
    expect(check({ op: 'number' })).toThrow(/logical/);
    expect(check({ first: 0, last: 0, layer: 'logical' })).not.toThrow();
    const broken = b.slice(); broken[physicalEntry(127)] = 0x60;
    expect(() => editLines(broken, b, { ...edit, layer: 'physical', first: 127, last: 127 })).toThrow(/following/);
  });
});

it('repeats, clears, restores and numbers outputs, including Auto for line 128', () => {
  const b = demoBlock(), range = [8, 9, 10];
  expect(outputs(editLines(b, b, { ...edit, op: 'fill' }), ...range)).toEqual(Array(3).fill('Button 1'));
  expect(outputs(editLines(b, b, { ...edit, op: 'auto' }), ...range)).toEqual(['Auto · 9', 'Auto · 10', 'Auto · 11']);
  const n = editLines(b, b, { ...edit, op: 'number' });
  expect(outputs(n, ...range)).toEqual(['Button 65', 'Button 66', 'Button 67']);
  expect(editLines(n, b, { ...edit, op: 'restore' })).toEqual(b);
  expect(outputs(numberOutputs(b, [10, 9, 127], 126), 9, 10, 127)).toEqual(['Button 127', 'Button 126', 'Auto · 128']);
  for (const lines of [[], [0, 0], [-1], [1, 2, 3, 4], [10, 15, 18]]) expect(() => numberOutputs(b, lines, 126)).toThrow();
});
