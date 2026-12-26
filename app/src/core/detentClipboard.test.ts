import { describe, expect, it } from 'vitest';
import { renameTecs, tecsName } from './detentBank';
import { copyDetents, pasteDetents } from './detentClipboard';
import { detentAddresses, detentControls, detentPool, NEW_DETENTS, readDetent, resizeSet, setType } from './detents';
import { demoBlock } from './mock';

describe('detent clipboard', () => {
  it('copies overlapping STECS sets, including the fourth stop but no header or adjacent data', () => {
    const b = demoBlock();
    for (let i = 0; i < 48; i++) b[0xb10 + i] = i + 5;
    b[0xb0b] = 3;
    const copy = copyDetents(b, 'stecs', 0, 1);
    expect(copy.entries[0].rows).toHaveLength(4);
    const old = b.slice(0xb10, 0xb40);
    b[0xb11] = 0x90;
    const wanted = b.slice();
    wanted.set(old, 0xb28);
    expect(pasteDetents(b, 'stecs', copy, 1, false)).toEqual(wanted);
    expect(b[0xb28]).toBe(29);
    expect(b[0xb0b]).toBe(3);
    expect(() => pasteDetents(b, 'stecs', copy, 9, false)).toThrow();
    expect(() => pasteDetents(b, 'tecs', copy, 0, false)).toThrow(/same throttle/);
    expect(() => pasteDetents(b, 'tecsXT', copy, 0, true)).toThrow(/same throttle/);
    expect(() => copyDetents(b, 'stecs', 2, 1)).toThrow(/order/);
    expect(() => copyDetents(b.subarray(0, 2048), 'stecs', 0, 0)).toThrow(/XT2/);
  });

  it('moves measured positions and widths between firmware versions while preserving every other bit', () => {
    const source = demoBlock(), dest = demoBlock(), at = 0xb10;
    source.set([0x2b, 0xda, 0xef, 183, 253, 0xdd, 0x38, 0xed], at);
    dest.set([3, 9, 0x42, 7, 8, 0xba, 0xf0, 0x26], at);
    dest[8] ^= 1;
    const copy = copyDetents(source, 'stecs', 0, 0);
    expect(() => pasteDetents(dest, 'stecs', copy, 0, false)).toThrow(/firmware/);
    const next = pasteDetents(dest, 'stecs', copy, 0, true);
    const expected = dest.slice();
    expected.set([0x2b, 0xda, 0x4f], at);
    expect(next).toEqual(expected);
    expect(readDetent(next, at)).toMatchObject({ type: 3, width: 12.6, position: 83.7, event: 2, button: 8, soft: false });
    dest[at + 6] = 1;
    const before = dest.slice();
    expect(() => pasteDetents(dest, 'stecs', copy, 0, true)).toThrow(/set 1, detent 2/);
    expect(dest).toEqual(before);
  });

  it('keeps complete named TECS sets separate from their measurements', () => {
    const source = demoBlock(), dest = demoBlock();
    renameTecs(source, 0, 'Source'); renameTecs(dest, 4, 'Target');
    const first = detentAddresses(source, 0, 'tecsXT')[4];
    const last = detentAddresses(dest, 4, 'tecsXT')[4];
    setType(source, first, 'tecsXT', 4, 5);
    source[first + 6] = 0xaf;
    setType(dest, last, 'tecsXT', 4, 5);
    dest[last + 6] = 0x35;
    detentControls(dest, last, 'tecsXT').position.write(dest, 72);
    const copy = copyDetents(source, 'tecsXT', 0, 0);
    const full = pasteDetents(dest, 'tecsXT', copy, 4, false);
    const travel = pasteDetents(dest, 'tecsXT', copy, 4, true);
    expect(tecsName(full, 4)).toBe('Source');
    expect(tecsName(travel, 4)).toBe('Target');
    expect(full[last + 6]).toBe(0xaf);
    expect(travel[last + 6]).toBe(0x35);
    expect(readDetent(travel, last, 'tecsXT').position).toBe(90);
  });

  it('shrinks before growing in a full variable pool and preserves following sets', () => {
    const b = demoBlock();
    NEW_DETENTS.write(b, 1);
    for (let i = 0; i < 64; i++) {
      const at = resizeSet(b, Math.floor(i / 5), { append: true });
      b[at + 5] = i + 1;
    }
    const source = b.slice();
    resizeSet(source, 12, { remove: 1 });
    resizeSet(source, 11, { remove: 1 });
    const toFour = copyDetents(b, 'tecs', 12, 12);
    const toFive = copyDetents(b, 'tecs', 0, 0);
    const full = pasteDetents(source, 'tecs', toFour, 12, false);
    const filled = pasteDetents(full, 'tecs', toFive, 12, false);
    expect(detentPool(filled).used).toBe(64);
    const swapped = pasteDetents(filled, 'tecs', copyDetents(b, 'tecs', 11, 12), 11, false);
    expect(swapped).toEqual(b);
    const prior = b.slice();
    expect(() => pasteDetents(b, 'tecs', toFive, 12, false)).toThrow(/full/);
    expect(() => pasteDetents(b, 'tecs', toFive, 12, true)).toThrow(/different number/);
    expect(b).toEqual(prior);
    expect(() => pasteDetents(demoBlock(), 'tecs', toFive, 0, false)).toThrow(/same throttle/);
    const shorter = pasteDetents(b, 'tecs', toFour, 0, false);
    expect(detentAddresses(shorter, 1, 'tecs').map(at => shorter[at + 5])).toEqual([6, 7, 8, 9, 10]);
  });
});
