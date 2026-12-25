import { describe, expect, it } from 'vitest';
import { changesByArea, draft, importSettings, push, redo, undo } from './draft';
import { demoBlock } from './mock';
import { blockCrcOk, withFixedCrc } from './block';
import { physicalAxisBase } from './schema';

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
    expect(mixed[0x900]).toBe(other[0x900]);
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
