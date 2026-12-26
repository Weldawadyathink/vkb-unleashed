import { describe, expect, it } from 'vitest';
import { profileSizes } from './block';
import { editLines, type GroupEdit } from './buttonGroup';
import { rowSends, setLayered } from './chart';
import { demoBlock } from './mock';
import { physicalSettings } from './physical';
import { copyRecords, pasteRecords } from './recordClipboard';
import { physicalEntry } from './schema';

const edit: GroupEdit = { op: 'copy', layer: 'both', first: 28, last: 28, target: 34, button: 1 };
const bytes = (b: Uint8Array, i: number) => [...b.slice(physicalEntry(i), physicalEntry(i + 1))];

describe.each(profileSizes)('plain Shift destinations in %i-byte profiles', size => {
  const profile = () => demoBlock().slice(0, size);
  it('preserves both encodings for the normal destination in the editor and control map', () => {
    for (const pair of [[0x9c, 28], [0x9c, 0x9c], [255, 127], [255, 255]]) {
      const b = profile();
      b.set(pair, physicalEntry(28));
      const orig = b.slice();
      for (const n of [0, 1] as const) {
        const f = physicalSettings(b, 28, orig)[n];
        expect(f.read(b)).toBe(0);
        for (const zero of [0, 29]) {
          f.write(b, zero);
          expect(bytes(b, 28)).toEqual(pair);
        }
        f.write(b, 61);
        expect(f.read(b)).toBe(61);
        f.write(b, 0);
        const layer = n ? 2 : 1;
        setLayered(b, 29, layer, null);
        expect(bytes(b, 28)).toEqual(pair);
        setLayered(b, 29, layer, 62);
        setLayered(b, 29, layer, null, undefined, orig);
        expect(bytes(b, 28)).toEqual(pair);
      }
      expect(b).toEqual(orig);
    }
  });
  it('relocates ordinary Shift destinations on both sides of a swap and on a clipboard paste', () => {
    const b = profile();
    b.set([0x9c, 0x9c, 0x9d, 75, 255, 127], physicalEntry(28));
    b.set([0xa2, 34, 0xb4, 35, 255, 255], physicalEntry(34));
    const snapshot = b.slice();
    const change = { ...edit, last: 30 };
    const copied = copyRecords(b, 'buttons', 28, 30);
    for (const out of [pasteRecords(b, copied, 34), editLines(b, b, change), editLines(b, b, { ...change, op: 'move' })]) {
      expect(bytes(out, 34)).toEqual([0xa2, 0xa2]);
      expect(bytes(out, 35)).toEqual([0xa3, 75]);
      expect(bytes(out, 36)).toEqual([255, 127]);
      expect(rowSends(out, 35, 1).via).toBe(35);
      expect(rowSends(out, 35, 2).via).toBe(35);
      expect(rowSends(out, 36, 2).via).toBe(76);
    }
    const swap: GroupEdit = { ...change, op: 'swap' };
    const moved = editLines(b, b, swap);
    expect(bytes(moved, 28)).toEqual([0x9c, 28]);
    expect(bytes(moved, 29)).toEqual([0xb4, 29]);
    expect(editLines(moved, b, swap)).toEqual(b);
    expect(b).toEqual(snapshot);
  });
  it('takes overlapping moves from the snapshot and leaves encoder continuations and sentinel bytes alone', () => {
    const b = profile();
    const moved = editLines(b, b, { ...edit, last: 31, target: 29, layer: 'physical', op: 'move' });
    for (let i = 29; i < 33; i++) expect(bytes(moved, i)).toEqual([128 + i, i]);
    b.set([0x63, 0x01, 0x81, 0x01], physicalEntry(0));
    const pasted = pasteRecords(b, copyRecords(b, 'buttons', 0, 1), 34);
    expect(bytes(pasted, 35)).toEqual([0x81, 0x01]);
    b.set([255, 127], physicalEntry(127));
    expect(bytes(editLines(b, b, { ...edit, first: 127, last: 127 }), 34)).toEqual([255, 127]);
    expect(bytes(editLines(b, b, { ...edit, target: 127 }), 127)).toEqual([255, 127]);
    const logical = editLines(b, b, { ...edit, layer: 'logical' });
    expect(bytes(logical, 34)).toEqual(bytes(b, 34));
  });
});
