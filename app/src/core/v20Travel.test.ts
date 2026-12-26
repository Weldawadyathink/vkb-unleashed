import { expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { ngAxis, ngAxisFields, ngUsageIndex, ngUsageLabel, ngUsages } from './v20';
import { NgTravel, ngAxisReports } from './v20Travel';

function fixture() {
  const original = ngExample();
  original[0x1e] = 8;
  for (let n = 0; n < 32; n++) original[ngAxis(n)] = n;
  original.set([0x20, 1, 12], ngAxis(0));
  original.set([0x25, 42, 10], ngAxis(31));
  const first = { reportId: 1, items: [
    { reportCount: 2, reportSize: 16, logicalMinimum: 0, logicalMaximum: 4095, usages: [0x10031, 0x10030] },
    { reportCount: 59, reportSize: 8, isConstant: true },
  ] };
  const second = { reportId: 2, items: [{ reportCount: 1, reportSize: 16, logicalMinimum: 0, logicalMaximum: 1023, usages: [0x200bf] }] };
  const layout = { vendorId: 0x231d, productId: 1, collections: [
    { usagePage: 1, usage: 4, inputReports: [first] }, { usagePage: 2, usage: 1, inputReports: [second] },
  ] };
  const primary = new Uint8Array(63);
  primary.set([0, 0, 0, 8]);
  primary[46] = 0xa5;
  return { original, first, second, layout, primary };
}

it('names all 32 V20 usages, isolates the six-bit selector and preserves unknown indices', () => {
  const { original } = fixture();
  const at = ngAxis(31) + 1;
  original[at] = 255;
  const selector = ngAxisFields(31).find(f => f.label === 'HID usage index')!;
  expect(ngUsageIndex(original, 31)).toBe(63);
  expect(ngUsageLabel(63)).toBe('HID index 63');
  expect(selector.read(original)).toBe(63);
  expect(ngUsages).toHaveLength(32);
  for (let i = 0; i < 32; i++) {
    selector.write(original, i);
    expect(original[at]).toBe(0x81 | i * 2);
    expect(ngUsageLabel(i)).toContain(ngUsages[i]);
  }
  expect(ngUsages[21]).toBe('Toe brake');
  expect(ngUsages[31]).toBe('Anti-torque');
  expect(() => selector.write(original, 32)).toThrow();
});

it('matches marked V20 primary and extra reports to outputs with independent ranges and timing', () => {
  const { original, layout, primary } = fixture();
  const m = new NgTravel(original, layout, 0);
  expect(m.sample(2, Uint8Array.of(255, 3), 0)).toBe(false);
  expect(m.sample(1, primary, 1)).toBe(true);
  expect(m.sample(2, Uint8Array.of(255, 3), 2)).toBe(true);
  expect(m.sample(2, Uint8Array.of(0, 4), 3)).toBe(false);
  expect(m.sample(2, new Uint8Array(3), 4)).toBe(false);
  expect(m.sample(1, primary, 1300)).toBe(false);
  expect(m.snapshot(1600).axes).toMatchObject([
    { index: 0, id: 1, raw: 2048, paused: false }, { index: 31, id: 2, low: 100, high: 100, paused: true },
  ]);
  expect(m.sample(2, Uint8Array.of(0, 0), 1601)).toBe(true);
  expect(m.snapshot(1602).axes[1]).toMatchObject({ value: 0, low: 0, high: 100 });
  m.clear();
  expect(m.sample(1, primary, 1603)).toBe(true);
  expect(m.snapshot(1604).axes[1].raw).toBeUndefined();
});

it('drops readings immediately on a slot change, bad marker or stale primary even if both edges arrive between paints', () => {
  const { original, layout, primary } = fixture();
  const m = new NgTravel(original, layout, 0);
  m.sample(1, primary, 1);
  m.sample(2, Uint8Array.of(0, 1), 2);
  primary[45] = 2;
  m.sample(1, primary, 3);
  expect(m.snapshot(4)).toEqual({ current: 2, axes: [] });
  primary[45] = 0;
  m.sample(1, primary, 5);
  expect(m.snapshot(6).axes[1].raw).toBeUndefined();
  m.sample(1, primary.subarray(0, 62), 7);
  expect(m.snapshot(7)).toEqual({ current: undefined, axes: [] });
  m.sample(1, primary, 8);
  expect(m.sample(2, new Uint8Array(2), 1520)).toBe(true);
  expect(m.snapshot(1521)).toEqual({ current: undefined, axes: [] });
  m.sample(1, primary, 1522);
  primary[46] = 0;
  m.sample(1, primary, 1523);
  expect(m.snapshot(1524).axes).toEqual([]);
});

it('does not infer V20 axes from duplicate names, disabled controllers or overlapping status fields', () => {
  const { original, first, layout } = fixture();
  original.set([0x22, 1, 12], ngAxis(2));
  expect([...ngAxisReports(original, layout).keys()]).toEqual([2]);
  expect(new NgTravel(original, layout, 0).unmatched).toMatchObject([
    { index: 0, reason: 'Shares a name with output 3' }, { index: 2, reason: 'Shares a name with output 1' },
  ]);
  expect(() => new NgTravel(original, layout, 8)).toThrow(/slot/);
  expect(() => new NgTravel(original.subarray(0, 4096), layout, 1)).toThrow(/V20/);
  original[0x1e] = 0;
  expect(ngAxisReports(original, layout).size).toBe(0);
  original[0x1e] = 8;
  original[ngAxis(2)] = 2;
  first.items[1].reportCount = 36;
  first.items.unshift({ reportSize: 8, reportCount: 23, isConstant: true });
  expect([...ngAxisReports(original, layout).keys()]).toEqual([2]);
  first.items[0].reportCount = 22;
  expect(ngAxisReports(original, layout).size).toBe(0);
});
