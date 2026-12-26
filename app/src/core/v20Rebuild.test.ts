import { describe, expect, it } from 'vitest';
import { NG_RECORD, profileSizes, withFixedCrc } from './block';
import { demoBlock } from './mock';
import { assignOutput, fieldsForOutput, keyboardShortcut } from './outputs';
import { curveBase, logicalAxisBase, physicalAxisBase, setLogicalButton } from './schema';
import { ngAxis, ngCurve, ngOutput, ngVirtual } from './v20';
import { ngDemo } from './v20Demo';
import { planNgRebuild } from './v20Rebuild';

const migrate = (target: Uint8Array, source: Uint8Array) => {
  const plan = planNgRebuild(target, withFixedCrc(source));
  const result = plan.apply(new Set(plan.changes.keys()));
  expect(result.subarray(0, NG_RECORD)).toEqual(target.subarray(0, NG_RECORD));
  return { ...plan, result };
};

describe('convert older profile settings onto an existing offline V20 pair', () => {
  it.each(profileSizes)('only selected values change across the %i-byte layout boundary', size => {
    const target = ngDemo().data, old = demoBlock().slice(0, size);
    old.set([0x65, 0x21], 8);
    old[logicalAxisBase(0)] |= 64;
    old[logicalAxisBase(0) + 2] |= 16;
    old[logicalAxisBase(0) + 3] = 65;
    old[logicalAxisBase(0) + 4] = 40;
    old[logicalAxisBase(0) + 7] = 58;
    old[curveBase(7) + 9] = 245;
    old[physicalAxisBase(0) + 4] = 7;
    setLogicalButton(old, 127, 31);
    target[ngAxis(0)] |= 64;
    const expected = target.slice();
    const plan = migrate(target, old);
    expect(plan.apply(new Set())).toEqual(expected);
    expect(plan.result[ngAxis(0)]).toBe(224);
    expect(plan.result[ngAxis(0) + 1]).toBe(129);
    expect(plan.result[ngVirtual(0) + 3]).toBe(65);
    expect(plan.result[ngVirtual(0) + 4]).toBe(40);
    expect(plan.result[ngVirtual(0) + 9]).toBe(58);
    expect(plan.result[ngVirtual(0) + 2]).toBe(100);
    expect(plan.result[ngCurve(7) + 9]).toBe(245);
    expect(plan.result[ngOutput(127)]).toBe(0x9e);
    expect(target).toEqual(expected);
    const onlyLast = new Set([plan.changes.findIndex(c => c.label === 'Line 128')]);
    expected[ngOutput(127)] = 0x9e;
    old.fill(0); target.fill(0);
    expect(plan.apply(onlyLast)).toEqual(expected);
    expect(() => plan.apply(new Set([-1]))).toThrow();
  });

  it('does not offer FA3 changes on shared input records or values over 100%', () => {
    const target = ngDemo().data, old = demoBlock();
    old[logicalAxisBase(0) + 7] = 101;
    expect(migrate(target, old).skipped.join()).toMatch(/FA3.*range/);
    old[logicalAxisBase(0) + 7] = 60;
    target[ngAxis(31)] = 32;
    expect(migrate(target, old).result[ngVirtual(0) + 9]).toBe(0);
  });

  it('refuses corrupted, unrelated or unrecognized files', () => {
    const target = ngDemo().data, old = demoBlock();
    expect(() => planNgRebuild(old, old)).toThrow(/V20/);
    expect(() => planNgRebuild(target, target)).toThrow(/Classic/);
    old[12] ^= 1;
    expect(() => planNgRebuild(target, old)).toThrow(/checksum/);
    old[2]++;
    expect(() => migrate(target, old)).toThrow(/controller type/);
    old[2]--;
    target[7] = 255;
    expect(() => migrate(target, old)).toThrow(/firmware/);
  });

  it('skips indirect, shared and circular fields and limits each deadzone', () => {
    const target = ngDemo().data, old = demoBlock();
    target[ngAxis(10)] = 32;
    target[ngVirtual(1) + 5] |= 64;
    target[ngVirtual(1) + 3] = 31;
    old[logicalAxisBase(1) + 4] = 255;
    const { result, skipped } = migrate(target, old);
    expect(result.slice(ngVirtual(0), ngVirtual(1))).toEqual(target.slice(ngVirtual(0), ngVirtual(1)));
    expect(result[ngVirtual(1) + 3]).toBe(31);
    expect(result[ngVirtual(1) + 4]).toBe(0);
    expect(skipped.join(' ')).toMatch(/unshared.*circular.*range/);
  });

  it('rebuilds extended keys only if the V20 destination already enables them', () => {
    const target = ngDemo().data, old = demoBlock();
    target[0xb] |= 12; target[0xe] &= ~4; target[0x10] |= 128;
    old[0x10] |= 128;
    keyboardShortcut(old, 100, 115, 65);
    const at = ngOutput(100);
    const blocked = migrate(target, old);
    expect(blocked.result.slice(at, at + 2)).toEqual(target.slice(at, at + 2));
    expect(blocked.skipped.join(' ')).toMatch(/extended keys/i);
    target[0xe] |= 4;
    expect(migrate(target, old).result.slice(at, at + 2)).toEqual(Uint8Array.of(114, 64));
  });

  it('respects logical output limits and refuses to enable USB features', () => {
    const target = ngDemo().data, old = demoBlock();
    setLogicalButton(old, 60, 33);
    assignOutput(old, 61, 'macro');
    keyboardShortcut(old, 62, 7, 3);
    assignOutput(old, 63, 'hat');
    fieldsForOutput(old, 63)[1].write(old, 3);
    expect(migrate(target, old).result.slice(ngOutput(60), ngOutput(64))).toEqual(new Uint8Array(8).fill(255));
    target[0xb] |= 12;
    target[0x1e] = 1;
    old[0x34] = old[0x35] = old[0x36] = 0;
    const { changes, result } = migrate(target, old);
    expect(changes.find(c => c.label === 'Line 63')?.group).toBe('keys');
    expect(result.slice(ngOutput(60), ngOutput(64))).toEqual(Uint8Array.of(255,255,255,255,6,2,0x74,2));
  });
});
