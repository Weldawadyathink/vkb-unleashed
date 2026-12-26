import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLASSIC_SIZE, loadBlockFile, profileSizes } from './block';
import { demoProfile } from './demoProfiles';
import { axisInfo } from './input';
import { linkDefaults, linkLine, routeBrake } from './link';
import { moduleSlot } from './modules';
import { brakeLines, brakePairs, brakePreview, pedalDefaults, planPedals } from './pedals';
import { extensionEntry } from './physical';
import { logicalAxisBase, physicalAxisBase, physicalEntry, sensorType } from './schema';

const base = { yaw: 0, drive: 3, minus: 1, plus: 2, mode: 5, threshold: 8 };
const blank = () => {
  const { stock: b } = demoProfile('rudder');
  for (const i of [1, 2, 3]) b.set([128 | i, i, 12, 10, 10, 0, 0, 0], logicalAxisBase(i));
  b[physicalAxisBase(3) + 3] = 8;
  b.fill(255, physicalEntry(0), physicalEntry(2));
  b[0x20] = 0;
  return b;
};
describe('T-Rudder axes and virtual brake routes', () => {
  it('detects the demo and preserves the whole configuration when reapplied', () => {
    const { stock: b } = demoProfile('rudder');
    expect(brakePairs(b)).toEqual([base]);
    expect(brakeLines(b, 3)).toEqual([1]);
    expect(pedalDefaults(b, 23)).toEqual({ ...base, line: 1 });
    expect(planPedals(b, { ...base, line: 1, precision: 2 }).changed).toBe(false);
    expect(sensorType(b, 3)).toBe(3);
    b[physicalEntry(0) + 1] = 3;
    b[extensionEntry(0)] = 127;
    const { next } = planPedals(b, { ...base, line: 1, mode: 7, minus: 2, plus: 1 });
    expect(brakePairs(next)).toEqual([{ ...base, mode: 7, minus: 2, plus: 1 }]);
    expect(next[extensionEntry(0)]).toBe(127);
    expect(next[physicalEntry(0) + 1]).toBe(3);
  });
  for (const size of profileSizes) it('creates a pair from unused outputs without touching calibration or yaw in ' + size, () => {
    const b = blank().slice(0, size);
    const original = b.slice();
    const defaults = pedalDefaults(b, 121);
    expect(defaults).toEqual({ ...base, line: 121 });
    const { next, warnings, changed } = planPedals(b, { ...defaults, precision: 122 });
    expect(changed).toBe(true);
    expect(next).toHaveLength(size);
    expect(warnings).toEqual([]);
    expect(b).toEqual(original);
    expect(brakePairs(next)).toEqual([base]);
    expect(brakeLines(next, 3)).toEqual([121]);
    expect(next.slice(physicalEntry(120), physicalEntry(122))).toEqual(Uint8Array.of(0x33, 0x33, 0x2a, 1));
    expect(axisInfo(next, 3)).toMatchObject({ enabled: true, visible: false, sensor: 3 });
    for (const i of [1, 2]) expect(axisInfo(next, i)).toMatchObject({ enabled: true, visible: true, centred: false, sensor: 3 });
    const at = physicalAxisBase(3);
    expect(next[at + 3]).toBe(0x68);
    expect(next.slice(at + 4, at + 8)).toEqual(b.slice(at + 4, at + 8));
    expect(next.slice(logicalAxisBase(0), logicalAxisBase(1))).toEqual(b.slice(logicalAxisBase(0), logicalAxisBase(1)));
    expect(next.slice(0, 0x34)).toEqual(original.slice(0, 0x34));
  });
  it('refuses ambiguous, active, shared, paired or already assigned resources', () => {
    const plan = { ...base, line: 2 };
    const b = blank();
    for (const patch of [{ yaw: 1 }, { plus: 3 }, { line: 0 }, { minus: 8 }, { mode: 9 }, { threshold: 101 }, { precision: 2 }])
      expect(() => planPedals(b, { ...plan, ...patch })).toThrow();
    function reject(change: (b: Uint8Array) => void, reason: RegExp) {
      const editable = blank();
      change(editable);
      const before = editable.slice();
      expect(() => planPedals(editable, plan)).toThrow(reason);
      expect(editable).toEqual(before);
    }
    reject(d => { d[physicalAxisBase(3)] &= ~8; }, /Virtual sensor/);
    reject(d => { d[logicalAxisBase(1)] |= 16; }, /unused/);
    reject(d => { d[logicalAxisBase(2) + 1] = 1; }, /HID usage/);
    reject(d => { d[logicalAxisBase(3) + 6] = 128; }, /relative/);
    reject(d => { d[logicalAxisBase(7)] = 0x33; }, /assigned/);
    reject(d => { d[logicalAxisBase(15)] = 0x33; }, /assigned/);
    reject(d => { moduleSlot(0, 0)[1].write(d, 4); }, /assigned/);
    reject(d => { d[logicalAxisBase(7) + 1] |= 64; d[logicalAxisBase(7) + 3] = 2; }, /circular/);
    reject(d => d.set([0x63, 0, 255, 255], physicalEntry(0)), /two-line/);
    reject(d => d.set([0x49, 255], physicalEntry(1)), /already has/);
    reject(d => d.set([0x80, 23], physicalEntry(1)), /already has/);
  });
  it('keeps lever calibration and buttons untouched on a BrakeV pair in the second bank', () => {
    const b = blank();
    b[0x1e] = 9;
    b.set([0x17, 7, 11, 30, 10, 0, 0, 0], logicalAxisBase(7));
    b.set([0x37, 3, 10, 0, 0, 0x2e, 8, 0], logicalAxisBase(8));
    b.set([0x37, 4, 10, 0, 0, 0xae, 8, 0], logicalAxisBase(9));
    b.set([0xb6, 2, 11, 30, 10, 0, 0, 0], logicalAxisBase(6));
    b.set([0, 0, 0, 0x80, 172, 175, 17, 4], physicalAxisBase(7));
    const before = b.slice();
    const plan = pedalDefaults(b, 9);
    expect(plan).toEqual({ yaw: 6, drive: 7, minus: 8, plus: 9, mode: 5, threshold: 8, axisInput: true, line: 9 });
    expect(planPedals(b, plan)).toMatchObject({ changed: false, detected: true });
    const shifted = planPedals(b, { ...plan, minus: 9, plus: 8, threshold: 19, mode: 7 });
    const expected = b.slice();
    expected.set([0xbe, 19], logicalAxisBase(8) + 5);
    expected.set([0x3e, 19], logicalAxisBase(9) + 5);
    expect(shifted.next).toEqual(expected);
    expect(b).toEqual(before);
    expect(() => planPedals(b, { ...plan, axisInput: false })).toThrow(/Virtual/);
    expect(() => planPedals(b, { ...plan, precision: 15 })).toThrow(/precision/);
    expect(() => planPedals(b, { ...plan, yaw: 8 })).toThrow();
    expect(() => planPedals(b.slice(0, CLASSIC_SIZE), plan)).toThrow();
    b.set([0x37, 5, 10, 0, 0, 0xae, 8, 0], logicalAxisBase(10));
    expect(brakePairs(b)).toHaveLength(2);
    expect(() => planPedals(b, plan)).toThrow(/share an output/);
  });

  it('uses spare outputs without hiding a visible lever or activating another virtual controller', () => {
    const b = blank(), plan = { ...base, line: 2, drive: 7, minus: 8, plus: 9, axisInput: true };
    b.set([0x37, 7, 11, 30, 10, 0, 0, 0], logicalAxisBase(7));
    for (const i of [8, 9]) b.set([i, i - 5, 12, 10, 10, 0, 0, 0], logicalAxisBase(i));
    b[0x1e] = 1;
    expect(() => planPedals(b, plan)).toThrow(/virtual controller/);
    b[0x1e] |= 8;
    expect(() => planPedals(b, plan)).toThrow(/hidden/);
    b[logicalAxisBase(7)] = 0x17;
    const before = b.slice();
    const target = planPedals(b, plan);
    expect(target.detected).toBe(false);
    expect(brakePairs(target.next)).toEqual([{ ...base, drive: 7, minus: 8, plus: 9 }]);
    expect(brakeLines(target.next, 7)).toEqual([]);
    const expected = before.slice();
    expected.set([0x37, 3, 12, 0, 0, 0x28, 8, 0], logicalAxisBase(8));
    expected.set([0x37, 4, 12, 0, 0, 0xa8, 8, 0], logicalAxisBase(9));
    expect(target.next).toEqual(expected);
    expect(b).toEqual(before);
    b[logicalAxisBase(8) + 1] = 4;
    expect(() => planPedals(b, plan)).toThrow(/HID usage/);
  });

  it('checks all button banks and ignores a byte in the middle of a two-line assignment', () => {
    const { stock: b } = demoProfile('rudder');
    b[physicalEntry(0) + 1] |= 128;
    b.set([0x63, 0, 0x33, 0x33], physicalEntry(2));
    expect(brakeLines(b, 3)).toEqual([]);
    expect(brakeLines(b.slice(0, CLASSIC_SIZE), 3)).toEqual([1]);
  });
  it('adjusts the local route to the selected line without changing the precision destination', () => {
    const c = linkDefaults(blank()); c.register = 16;
    const next = routeBrake(c, 1);
    expect(next.register).toBe(1);
    expect(next.routes.map(r => linkLine(next.register, r.target))).toEqual([1, 122]);
    expect(c.register).toBe(16);
    expect(() => routeBrake(c, 122)).toThrow(/distinct/);
    expect(() => routeBrake(c, 129)).toThrow();
  });
  it('shows straight, split, progressive and unloaded responses around the threshold', () => {
    expect(brakePreview(base, .08, true)).toEqual({ minus: 1, plus: 1, drive: 1 });
    expect(brakePreview(base, .09, true)).toEqual({ minus: 0, plus: 1, drive: 1 });
    expect(brakePreview({ ...base, mode: 7 }, -.54, true).plus).toBeCloseTo(.5);
    expect(brakePreview({ ...base, mode: 8 }, .54, false).plus).toBeCloseTo(.5);
    expect(brakePreview({ ...base, mode: 8, threshold: 100 }, 1, false).plus).toBe(0);
    expect(brakePreview({ ...base, mode: 6 }, -1, true).plus).toBe(0);
  });
});

const directory = process.env.VKB_PROFILE_DIR;
if (directory) for (const name of readdirSync(directory).filter(n => /(?:TRDR-Brakes|T-Link).*\.cfg$/i.test(n))) {
  it('detects the published pedal configuration and preserves every byte of ' + name, () => {
    const b = loadBlockFile(new Uint8Array(readFileSync(join(directory, name))));
    const detected = pedalDefaults(b, 1);
    expect(detected).toEqual({ drive: 3, yaw: 6, minus: 5, plus: 7, mode: 5, threshold: 8, line: name.includes('T-Link') ? 121 : 7 });
    expect(planPedals(b, detected).next).toEqual(b);
  });
}

const gripFile = 'VKBsim Gunfighter MCG Ultimate Differential Braking.cfg';
if (directory && readdirSync(directory).includes(gripFile)) {
  it('recognizes the Gunfighter MCG Ultimate lever and keeps both virtual brakes unchanged', () => {
    const b = loadBlockFile(new Uint8Array(readFileSync(join(directory, gripFile))));
    const setup = pedalDefaults(b, 1);
    expect(setup).toMatchObject({ drive: 7, minus: 8, plus: 9, yaw: 6, mode: 5, threshold: 8, axisInput: true });
    expect(planPedals(b, setup).next).toEqual(b);
    const changed = planPedals(b, { ...setup, threshold: 12 }).next;
    const expected = b.slice();
    expected[0x620] = expected[0x628] = 12;
    expect(changed).toEqual(expected);
  });
}
