import { describe, expect, it } from 'vitest';
import { axisWarnings, setPartner } from './axes';
import { CLASSIC_SIZE, XT_SIZE, BLOCK_SIZE } from './block';
import { deadzonePlan, OutputRange } from './deadzones';
import { demoBlock } from './mock';
import { logicalAxisBase } from './schema';

describe('quick deadzone changes', () => {
  it.each([CLASSIC_SIZE, XT_SIZE, BLOCK_SIZE])('updates centre and end values independently for %i bytes', size => {
    const b = demoBlock().slice(0, size);
    const x = logicalAxisBase(0), y = logicalAxisBase(1), t = logicalAxisBase(3);
    b[t] &= ~128;
    const before = b.slice();
    const set = new Set([0, 1, 3]);
    expect(deadzonePlan(b, set, { relative: true, centre: -0.7, ends: 0.2 }).changes).toEqual([
      { offset: x + 3, value: 23 }, { offset: x + 4, value: 12 },
      { offset: y + 3, value: 23 }, { offset: y + 4, value: 12 },
      { offset: t + 3, value: 2 }, { offset: t + 4, value: 32 },
    ]);
    expect(deadzonePlan(b, set, { relative: false, centre: 0 }).changes).toEqual([
      { offset: x + 3, value: 0 }, { offset: y + 3, value: 0 },
    ]);
    expect(b).toEqual(before);
    expect(deadzonePlan(b, new Set(), { relative: false, ends: 25 }).changes).toEqual([]);
  });
  it('honours sharing even when several dependent axes and the primary are selected', () => {
    const b = demoBlock();
    setPartner(b, 1, 0);
    setPartner(b, 2, 0);
    b[logicalAxisBase(2)] &= ~128;
    expect(deadzonePlan(b, new Set([2, 1]), { relative: true, centre: 2 }).changes).toEqual([]);
    const { changes } = deadzonePlan(b, new Set([0, 1, 2]), { relative: true, centre: 20.6, ends: -3 });
    expect(changes).toEqual([
      { offset: logicalAxisBase(0) + 3, value: 236 }, { offset: logicalAxisBase(0) + 4, value: 0 },
      { offset: logicalAxisBase(1) + 4, value: 0 }, { offset: logicalAxisBase(2) + 4, value: 0 },
    ]);
  });
  it('clamps increments, preserves untouched bytes above the slider limit and checks every user input', () => {
    const b = demoBlock(), at = logicalAxisBase(0);
    b[at + 4] = 255;
    expect(deadzonePlan(b, new Set([0]), { relative: true, centre: 25, ends: 0 }).changes)
      .toEqual([{ offset: at + 3, value: 250 }]);
    for (const centre of [-1, 0.15, 25.1, NaN, Infinity]) expect(() =>
      deadzonePlan(b, new Set([0]), { relative: false, centre })).toThrow();
    for (const i of [-1, 6, 17, 1.5, NaN]) expect(() =>
      deadzonePlan(b, new Set([i]), { relative: false, ends: 2 })).toThrow();
    b[logicalAxisBase(8)] |= 16;
    expect(deadzonePlan(b, new Set([8]), { relative: false, ends: 1 }).changes)
      .toEqual([{ offset: logicalAxisBase(8) + 4, value: 10 }]);
    expect(() => deadzonePlan(b.slice(0, CLASSIC_SIZE), new Set([8]), { relative: false, ends: 1 })).toThrow();
  });
  it('ignores a missing partner in an older profile when unlinking it', () => {
    const b = demoBlock().slice(0, CLASSIC_SIZE), at = logicalAxisBase(1);
    b[at + 1] |= 64;
    b[at + 3] = 15;
    expect(axisWarnings(b).join()).toContain('shares a deadzone');
    setPartner(b, 1, null);
    expect(b[at + 3]).toBe(0);
  });
});

it('measures the observed output over all complete reports, with absolute bounds for each axis', () => {
  const result = new OutputRange(), original = demoBlock(), bytes = new Uint8Array(63);
  result.sample(1, bytes.slice(0, 31)); result.sample(12, bytes);
  expect(result.percent(original, 0)).toBeUndefined();
  bytes.set([0xff, 0x07, 0x00, 0x10]);
  result.sample(1, bytes);
  bytes[1] = 0xf;
  result.sample(1, bytes);
  expect(result.count).toBe(2);
  expect(result.percent(original, 0)).toEqual({ low: 2047 * 100 / 4095, high: 100 });
  for (const i of [1, 6, 8]) expect(result.percent(original, i)).toBeUndefined();
});
