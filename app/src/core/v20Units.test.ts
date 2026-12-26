import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { ngAllocation, ngUnitAddress, ngUnitFields } from './v20Units';

describe('V20 controller unit table', () => {
  it('decodes split counts, limits and image ID at both boundaries', () => {
    const b = ngExample();
    expect(ngUnitAddress(0)).toBe(0x800);
    expect(ngUnitAddress(23)).toBe(0x8b8);
    expect(() => ngUnitAddress(24)).toThrow();
    expect(() => ngAllocation(new Uint8Array(4096))).toThrow(/complete/);
    const f = ngUnitFields(23);
    b.set([0xc5, 0xff, 0xff, 0xff, 0x57, 0xfe, 0x89, 0xab], 0x8b8);
    expect(Object.fromEntries(Object.entries(f).map(([key, def]) => [key, def.read(b)]))).toEqual({
      type: 5, width: 8, height: 3, screen: 2, image: 255, axes: 7, buttons: 15, encoders: 3, axis: 32, button: 128, encoder: 32,
    });
    for (const def of Object.values(f)) def.write(b, def.read(b));
    expect([...b.subarray(0x8b8, 0x8c0)]).toEqual([0xc5, 0xff, 0xff, 0xff, 0x57, 0xfe, 0x89, 0xab]);
    expect(() => f.axis.write(b, 33)).toThrow();
    expect(() => f.width.write(b, 0)).toThrow();
    expect(() => f.height.write(b, 4)).toThrow();
    expect(() => f.image.write(b, 256)).toThrow();
    expect(() => f.type.write(b, 63)).toThrow();
    expect(ngAllocation(b).warnings).toHaveLength(3);
  });

  it('checks overlaps, leaves unused starts intact and only edits start bits in populated units', () => {
    const b = ngExample();
    b.set([0x41, 0x26, 0, 0, 0, 0, 0x4a, 0x6d], 0x800);
    b.set([0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], 0x808);
    b.set([3, 0xa6, 0x0f, 0, 0x23, 0x56, 0x89, 0xab], 0x8b8);
    const expected = b.slice();
    expected.set([3, 0xa6, 0x3f, 8], 0x8b8);
    const plan = ngAllocation(b);
    expect(plan.warnings).toHaveLength(2);
    expect(plan.blockers).toHaveLength(0);
    expect(plan.totals).toEqual({ axes: 1, buttons: 6, encoders: 2 });
    expect(plan.changes).toEqual([
      { unit: 24, resource: 'buttons', count: 3, from: 1, to: 4 },
      { unit: 24, resource: 'encoders', count: 1, from: 1, to: 2 },
    ]);
    expect(plan.next).toEqual(expected);
    expect(ngAllocation(plan.next!).changes).toHaveLength(0);
    expect(b[0x8ba]).toBe(15);
  });

  it('refuses to renumber any unit when an allocation would wrap or the type is unknown', () => {
    const b = ngExample();
    b[0x800] = 18;
    expect(ngAllocation(b).next).toBeNull();
    for (let i = 0; i < 24; i++) b.set([0xc1, 0x7f, 0, 0], 0x800 + i * 8);
    const plan = ngAllocation(b);
    expect(plan.next).toBeNull();
    expect(plan.blockers).toHaveLength(3);
    expect(plan.totals).toEqual({ axes: 168, buttons: 360, encoders: 72 });
    expect(b[0x80a]).toBe(0);
  });
});
