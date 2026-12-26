import { describe, expect, it } from 'vitest';
import { setPartner } from './axes';
import { BLOCK_SIZE, CLASSIC_SIZE, XT_SIZE } from './block';
import { OutputRange } from './deadzones';
import { demoBlock } from './mock';
import { movedAxes, quickAxes, quickTravel } from './quickSetup';
import { logicalAxisBase } from './schema';

describe('quick setup output edits', () => {
  it.each([CLASSIC_SIZE, XT_SIZE, BLOCK_SIZE])('keeps links, precision, source reversal and sensor data in a %i-byte profile', size => {
    const b = demoBlock().slice(0, size);
    const at = logicalAxisBase(0), next = logicalAxisBase(1), throttle = logicalAxisBase(3);
    b[at + 2] |= 16;
    b[throttle] &= ~128;
    setPartner(b, 1, 0);
    const original = b.slice();
    const [x, y, , t] = quickAxes(b);
    expect(x.low?.label).toContain('Centre');
    expect(y.low).toBeUndefined();
    expect(y.linked).toBe(true);
    expect(t.low?.label).toContain('Low end');
    expect(t.high.label).toContain('High end');
    x.invert.write(b, 1);
    x.low!.write(b, 2.1);
    y.high.write(b, 4.2);
    t.low!.write(b, 1.3);
    t.high.write(b, 25);
    for (const value of [25.1, 0.25, -0.1, Infinity]) expect(() => t.high.write(b, value)).toThrow();
    original[at] |= 64;
    original[at + 3] = 21;
    original[next + 4] = 42;
    original[throttle + 3] = 13;
    original[throttle + 4] = 250;
    expect(b).toEqual(original);
    b[at] &= ~16;
    expect(quickAxes(b)[0]).toMatchObject({ n: 1, linked: false, low: undefined });
  });

  it('keeps the last extended slot and ignores disabled or missing outputs', () => {
    const b = demoBlock();
    b[logicalAxisBase(15)] |= 16;
    expect(quickAxes(b).map(r => r.n)).toEqual([0, 1, 2, 3, 4, 5, 15]);
    expect(quickAxes(b.slice(0, CLASSIC_SIZE)).map(r => r.n)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('samples sub-frame travel, filters invalid reports and only highlights movement above the noise threshold', () => {
    const r = new OutputRange(), b = demoBlock(), data = new Uint8Array(32);
    expect(r.sample(12, data)).toBe(false);
    expect(r.sample(1, data.subarray(0, 31))).toBe(false);
    expect(r.sample(1, data)).toBe(true);
    expect(r.sample(1, data)).toBe(false);
    data.set([255, 15, 204, 0, 0, 4, 0, 8]);
    r.sample(1, data);
    data[1] = 0;
    r.sample(1, data);
    const result = quickTravel(b, r);
    expect(result[0]).toEqual({ low: 0, high: 100, value: 100 * 255 / 4095 });
    expect(result[3]).toBeUndefined(); // beyond configured 11 bits
    expect(result[6]).toBeUndefined(); // disabled
    expect(movedAxes(result).map(m => m.n)).toEqual([0, 2]);
    expect(r.count).toBe(4);
  });
});
