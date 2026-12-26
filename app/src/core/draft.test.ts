import { describe, expect, it } from 'vitest';
import { changesByArea, draft, importSettings, push, redo, undo, type ImportMode } from './draft';
import { demoBlock } from './mock';
import { blockCrcOk, withFixedCrc } from './block';
import { physicalAxisBase, REGIONS } from './schema';

describe('edit history', () => {
  it('separates lighting, curves and global options in shared bytes', () => {
    const b = demoBlock(), next = b.slice();
    for (const at of [0xd, 0x10, 0x5e0]) next[at] ^= 255;
    const lights = importSettings(b, next, ['leds']);
    expect(lights[0x5e0] ^ b[0x5e0]).toBe(0x78);
    expect(lights[0x10] ^ b[0x10]).toBe(0x38);
    const options = importSettings(b, next, ['options']);
    expect(options[0x5e0] ^ b[0x5e0]).toBe(0x87);
    expect(options[0x10] ^ b[0x10]).toBe(0xc7);
    expect(options[0xd]).toBe(b[0xd]);
    expect(importSettings(b, next, ['axes'])[0xd]).toBe(next[0xd]);
  });
  it('supports grouped edits, undo, redo and branching without changing the baseline', () => {
    const initial = demoBlock();
    let h = draft(initial);
    const update = (v: number, group = false) => {
      const block = h.present.block.slice(); block[100] = v;
      h = push(h, { block, experimental: true }, group);
    };
    update(17); update(18, true);
    expect(h.past.length).toBe(1);
    h = undo(h);
    expect(h.present.block).toEqual(initial);
    expect(h.present.experimental).toBeUndefined();
    expect(redo(h).present.block[100]).toBe(18);
    update(19);
    expect(redo(h).present.block[100]).toBe(19);
    for (let i = 0; i < 250; i++) update(i);
    expect(h.past.length).toBe(100);
    expect(initial).toEqual(demoBlock());
  });

  it('imports selected regions and preserves sensor data on both banks', () => {
    const mine = demoBlock(), other = mine.slice();
    for (const off of [0xb, 0xc, 0x36, 0x900, 0x10c, 0x800, 0x6ce, 0x5e0, 0x3b8, 0xc00, 0x690, 0x320]) other[off] ^= 1;
    for (const n of [0, 15]) other.fill(255, physicalAxisBase(n), physicalAxisBase(n) + 8);
    other[0x6ba] = 255; other[0x6bb] = 255;
    const mixed = importSettings(mine, other, ['buttons', 'axes']);
    expect(blockCrcOk(mixed)).toBe(true);
    expect(mixed[0x10c]).toBe(other[0x10c]);
    expect(mixed[0x900]).toBe(mine[0x900]);
    expect(mixed[0x6ce]).toBe(mine[0x6ce]);
    expect(mixed[0x6ba]).toBe(0xf8);
    expect(mixed[0x6bb]).toBe(0xff);
    expect(mixed[0x3b8]).toBe(mine[0x3b8]);
    for (const n of [0, 15]) {
      const at = physicalAxisBase(n);
      expect(mixed[at] & 3).toBe(mine[at] & 3);
      expect(mixed[at + 2]).toBe(255);
      expect(mixed[at + 4]).toBe(mine[at + 4]);
      expect(mixed[at + 7] & 0x1f).toBe(mine[at + 7] & 0x1f);
      expect(mixed[at + 7] & 0xe0).toBe(0xe0);
    }
    expect(importSettings(mine, other, 'preserve')[0xc]).toBe(mine[0xc]);
    expect(importSettings(mine, other, 'preserve')[0x3b8]).toBe(other[0x3b8]);
    expect(importSettings(mine, other, 'full')).toEqual(other);
    expect(changesByArea(mine, withFixedCrc(mixed)).every(g => g.start > 0)).toBe(true);
    other[2] = 22;
    expect(() => importSettings(mine, other, ['buttons'])).toThrow(/model/);
  });
});

describe('import boundaries', () => {
  it('covers the whole block exactly once in address order for changed byte navigation', () => {
    const before = demoBlock(), after = before.map(n => n ^ 255);
    let next = 0;
    for (const region of REGIONS) {
      expect(region.start).toBe(next);
      expect(region.end).toBeGreaterThanOrEqual(next);
      next = region.end + 1;
    }
    expect(next).toBe(before.length);
    expect(changesByArea(before, after).flatMap(g => g.offsets))
      .toEqual(Array.from({ length: after.length - 8 }, (_, i) => i + 8));
  });

  it('only restores undocumented tables and the USB product ID with an explicit full restore', () => {
    const current = demoBlock(), source = current.slice();
    const opaque = [0x732, 0x78f, 0x900, 0x9ff, 0xa00, 0xaff, 0xdb2, 0xfff];
    for (const n of [...opaque, 0xf, 0x327, 0x5f0, 0x5f1, 0x8ff]) source[n] ^= 255;
    const file = withFixedCrc(source);
    const modes: ImportMode[] = ['preserve', ['buttons', 'options']];
    for (const mode of modes) {
      const copy = importSettings(current, file, mode);
      expect(opaque.map(n => copy[n])).toEqual(opaque.map(n => current[n]));
      expect(copy[0xf] ^ current[0xf]).toBe(0x1f);
      expect(copy[0x327]).toBe(source[0x327]);
      expect(copy[0x8ff]).toBe(source[0x8ff]);
      expect(blockCrcOk(copy)).toBe(true);
    }
    const options = importSettings(current, file, ['options']);
    expect(options[0x5f0]).toBe(source[0x5f0]);
    expect(options[0x5f1] ^ current[0x5f1]).toBe(15);
    expect(importSettings(current, file, 'full')).toEqual(file);
  });

  it.each([0x2130, 0x220c])('keeps trigger calibration, only imports grip fields with modules on firmware %i', fw => {
    const b = demoBlock();
    b.set([fw, fw >> 8], 8);
    const current = withFixedCrc(b), source = current.slice();
    source.fill(0xff, 0x31c, 0x330);
    const options = importSettings(current, source, ['options']);
    const ext = importSettings(current, source, ['ext']);
    expect(options[0x327]).toBe(255);
    expect(ext[0x327]).toBe(current[0x327]);
    expect(options.subarray(0x31c, 0x327)).toEqual(current.subarray(0x31c, 0x327));
    expect(ext.slice(0x31c, 0x324)).toEqual(Uint8Array.of(fw < 0x219f ? 255 : 224, 255, 0, 0, 0, 128, 255, 3));
    expect(ext.slice(0x328, 0x32b)).toEqual(Uint8Array.of(255, fw < 0x219f ? 255 : 63, fw < 0x219f ? 31 : 0));
    const preserved = importSettings(current, source, 'preserve');
    expect(preserved.slice(0x31e, 0x322)).toEqual(Uint8Array.of(0, 0, 0, 128));
    for (const selected of [ext, options, preserved]) {
      expect(selected.slice(0x324, 0x327)).toEqual(current.slice(0x324, 0x327));
      expect(selected.slice(0x32b, 0x330)).toEqual(current.slice(0x32b, 0x330));
    }
  });

  it('leaves extension areas alone when the firmware predates button extensions', () => {
    const b = demoBlock();
    b.set([0x10, 0x21], 8);
    const current = withFixedCrc(b), source = current.slice();
    for (const at of [0x5f2, 0x5ff, 0x800, 0x8ff, 0x6bf]) source[at] ^= 23;
    expect(importSettings(current, source, ['buttons', 'options'])).toEqual(current);
  });
});
