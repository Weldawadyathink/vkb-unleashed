import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { ngAllocation, ngUnitFields } from './v20Units';
import { ngUnitEncoders } from './v20UnitEncoders';

const contact = (i: number) => 3072 + 2048 + 3 * i;
const sample = () => {
  const b = ngExample();
  b.set([0x41, 0x06, 0, 0, 0xac, 0x91, 0x72, 0xfe], 0x800); // 1 axis, 3 buttons
  b.set([0x43, 0x46, 0, 0], 0x810); // 1 axis, 2 encoders, 3 buttons
  b.set([0x03, 0x24, 0, 0], 0x8b8); // 1 encoder, 2 buttons
  for (let n = 0; n < 128; n++) b.set([0xfb, n, n], contact(n));
  return b;
};

describe('V20 physical contact allocation', () => {
  it('pads once before each odd offset and keeps real button and contact counts separate', () => {
    const b = sample();
    const ordinary = ngAllocation(b);
    expect(ordinary.contacts).toBe(8);
    expect(ordinary.pairs).toEqual([]);
    const plan = ngUnitEncoders(b, new Set());
    expect(plan.gaps).toEqual([4, 12]);
    expect(plan.contacts).toBe(16);
    expect(plan.totals).toEqual({ axes: 2, buttons: 8, encoders: 3 });
    expect(plan.rows).toEqual([
      { unit: 3, encoder: 1, first: 5, reason: '' }, { unit: 3, encoder: 2, first: 7, reason: '' },
      { unit: 24, encoder: 3, first: 13, reason: '' },
    ]);
    const expected = b.slice();
    expected.set([0x43, 0xc6, 0x80, 0], 0x810);
    expected.set([0x03, 0x24, 0xe0, 0x10], 0x8b8);
    expect(plan.next).toEqual(expected);
    expect(ngAllocation(plan.next!, true).changes).toEqual([]);
    expect(b).toEqual(sample());
  });

  it('changes only selected pairs and skips existing encoders including custom routes', () => {
    const b = sample();
    b.set([0x62, 0x80, 0x45, 0x22, 0x60, 0x12], contact(4));
    b.set([0x2f, 0, 255], contact(7));
    const plan = ngUnitEncoders(b, new Set([2]));
    const expected = ngAllocation(b, true).next!;
    expected.set([0x60, 6, 6, 6, 0, 0], contact(6));
    expect(plan.next).toEqual(expected);
    expect(plan.rows[0].reason).toMatch(/Existing/);
    expect(ngUnitEncoders(plan.next!, new Set()).rows[1].reason).toMatch(/Existing/);
    for (const choice of [-1, 0, 1, 4, 2.5]) expect(() => ngUnitEncoders(b, new Set([choice]))).toThrow(/available/);
  });

  it('protects shifted buttons, generators, custom mappings, unknown records and misplaced encoders', () => {
    for (const type of [0xf8, 0xf9, 0xfa, 0x20, 0x48, 0x61, 0x50, 0x80]) {
      const b = sample();
      b[contact(5)] = type;
      expect(ngUnitEncoders(b, new Set()).rows[0].reason).toContain('Contact 6');
      expect(() => ngUnitEncoders(b, new Set([1]))).toThrow(/available/);
    }
  });

  it('never wraps when a final encoder alone would exceed the contact table', () => {
    const b = ngExample();
    for (let n = 0; n < 8; n++) b.set([1, 30], 0x800 + 8 * n);
    b.set([1, 12], 0x840);
    b.set([3, 0x20], 0x8b8);
    b.fill(255, contact(0), contact(128));
    const check = () => ngUnitEncoders(b, new Set());
    expect(check().contacts).toBe(128);
    expect(check().next).not.toBeNull();
    expect(check().rows[0].reason).toMatch(/lower output/);
    expect(() => ngUnitEncoders(b, new Set([1]))).toThrow(/available/);
    ngUnitFields(8).buttons.write(b, 7);
    expect(check().contacts).toBe(130);
    expect(check().blockers.join(' ')).toContain('130 contacts');
    expect(check().next).toBeNull();
    expect(ngAllocation(b).next).not.toBeNull();
  });
});

it('offers only the standard NoF record for encoder assignment and keeps other data intact', () => {
  const b = sample();
  b.set([0x7f, 255, 255], contact(5));
  expect(ngUnitEncoders(b, new Set()).rows[0].reason).toBe('');
  b[contact(5) + 2] = 5;
  expect(ngUnitEncoders(b, new Set()).rows[0].reason).toContain('Contact 6');
});
