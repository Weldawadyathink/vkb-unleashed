import { describe, expect, it } from 'vitest';
import { demoBlock } from './mock';
import { assignPhysical, extensionEntry, physicalSettings } from './physical';
import { physicalEntry } from './schema';
import { checkValues, field } from './testFields';

const n = 121, at = physicalEntry(n), ext = extensionEntry(n);
function setup(kind: 'relative' | 'trim', size = 4096, version = 0x220c) {
  const b = demoBlock().slice(0, size);
  b.set([version & 255, version >> 8], 8);
  assignPhysical(b, n, kind);
  const fields = () => physicalSettings(b, n);
  const get = (name: string) => field(fields(), name);
  const set = (name: string, value: number) => get(name).write(b, value);
  const bytes = () => [b[at], b[at + 1], b[ext], b[ext + 1]];
  return { b, fields, get, set, bytes };
}

describe('Trimmer and relative axis button settings', () => {
  it('uses separate axis banks for steps and percentages and only offers free multipliers when active', () => {
    const { b, get, set, bytes } = setup('trim');
    set('Trim axis', 16);
    set('Custom multiplier', 256);
    expect(bytes()).toEqual([0x31, 0x87, 255, 0]);
    set('Trim multiplier', 10);
    expect(bytes()).toEqual([0x31, 0xd7, 255, 0]);
    expect(() => get('Custom multiplier')).toThrow();
    set('Trimmer action', 2);
    expect(bytes()).toEqual([0x32, 0xd7, 255, 0]);
    set('Trimmer action', 5);
    expect(bytes()).toEqual([0x35, 0, 0, 0]);
    b[ext] = 3;
    set('Trim axis', 14);
    set('Set position (%)', 95);
    expect(bytes()).toEqual([0x35, 0x9d, 0x83, 0]);
    set('Trimmer action', 6);
    expect(get('Trim axis').read(b)).toBe(14);
    expect(get('Set position (%)').read(b)).toBe(95);
    set('Trim axis', 1);
    expect(bytes()).toEqual([0x36, 0x98, 3, 0]);
  });
  it('handles signed offsets, incremental mode, firmware limits and transitions to and from a mask', () => {
    const { b, fields, set, get, bytes } = setup('trim');
    b[ext + 1] = 5;
    set('Trimmer action', 8);
    set('Trim axis', 16);
    set('Signed position (%)', -93);
    expect(() => set('Signed position (%)', -101)).toThrow();
    set('Incremental', 1);
    expect(bytes()).toEqual([0x35, 15, 163, 0xc5]);
    expect(get('Signed position (%)').read(b)).toBe(-93);
    checkValues(b, fields());
    set('Trimmer action', 0);
    expect(bytes()).toEqual([0x30, 0, 0, 5]);
    set('Axis 1', 1); set('Axis 16', 1);
    set('Trimmer action', 9);
    expect(bytes()).toEqual([0x30, 1, 128, 0x85]);
    set('Trimmer action', 7);
    expect(bytes()).toEqual([0x37, 1, 128, 5]);
    const early = setup('trim', 4096, 0x216f);
    early.set('Trimmer action', 8);
    expect(() => early.get('Incremental')).toThrow();
    for (const fw of [0x2170, 0x219d, 0x219e]) {
      const { set, get } = setup('trim', 4096, fw);
      set('Trimmer action', 8);
      expect(get('Incremental')).toBeDefined();
      if (fw > 0x219d) set('Trimmer action', 9);
      else expect(() => set('Trimmer action', 9)).toThrow();
    }
  });
  it('keeps both positions distinct and erases incompatible mask data when changing modes', () => {
    const { b, get, fields, set, bytes } = setup('relative');
    set('Axis 16', 1); set('Relative action', 1);
    expect(bytes()).toEqual([0x2d, 1, 128, 0]);
    set('Relative action', 2);
    expect(bytes()).toEqual([0x2d, 0, 0, 128]);
    expect(() => get('Second value (%)')).toThrow();
    set('First axis', 16); set('Second axis', 15);
    set('First value (%)', 85); set('Second value (%)', 92);
    expect(bytes()).toEqual([0x2d, 255, 85, 220]);
    checkValues(b, fields());
    set('Relative action', 0);
    expect(bytes()).toEqual([0x2c, 0, 0, 0]);
  });
  it.each([[1024, 0x220c], [2048, 0x220c], [4096, 0x212f]])('keeps legacy %i axis fields within eight channels', (size, version) => {
    const { get, set } = setup('trim', size, version);
    expect(() => set('Trim axis', 9)).toThrow();
    expect(get('Trim multiplier').choices?.[0]).toBe('×1');
    expect(() => get('Custom multiplier')).toThrow();
    set('Trimmer action', 6);
    expect(() => set('Trim axis', 9)).toThrow();
    expect(() => set('Trimmer action', 8)).toThrow();
    expect(() => setup('relative', size, version).set('Relative action', 2)).toThrow();
  });
});
