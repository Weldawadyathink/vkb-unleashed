import { describe, expect, it } from 'vitest';
import { NG_RECORD, profileSizes, withFixedCrc } from './block';
import { demoBlock } from './mock';
import { assignOutput, fieldsForOutput, keyboardShortcut } from './outputs';
import { curveBase, logicalAxisBase, physicalAxisBase, physicalEntry, setLogicalButton } from './schema';
import { ngAdvanced, ngAxis, ngContact, ngCurve, ngOutput, ngVirtual } from './v20';
import { setNgFunction } from './v20Buttons';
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

  it.each(profileSizes)('translates independent Shift routes from %i bytes without copying the contact type', size => {
    const target = ngDemo().data, old = demoBlock().slice(0, size);
    const at = ngContact(8);
    target.set([0xff, 0xc0, 0xfe], at);
    old.set([0x89, 0x80 | 126], physicalEntry(8));
    const result = migrate(target, old);
    const one = result.changes.findIndex(c => c.label === 'Contact 9 · Shift 1');
    const two = result.changes.findIndex(c => c.label === 'Contact 9 · Shift 2');
    expect(result.changes[one]).toMatchObject({ group: 'shift', from: 'Normal assignment', to: 'Line 10' });
    expect(result.changes[two]).toMatchObject({ group: 'shift', to: 'Line 127' });
    const expected = target.slice();
    old.fill(0); target.fill(0);
    expected.set([0xfe, 9, 0xfe], at);
    expect(result.apply(new Set([one]))).toEqual(expected);
    expected.set([0xfd, 0xc0, 126], at);
    expect(result.apply(new Set([two]))).toEqual(expected);
    expected.set([0xfc, 9, 126], at);
    expect(result.apply(new Set([two, one]))).toEqual(expected);
  });

  it.each([[0xff, 0xff], [0xff, 0x7f], [0x88, 8]])('keeps normal assignment %i %i distinct from V20 line 128', (a, b) => {
    const target = ngDemo().data, old = demoBlock(), at = ngContact(8);
    old.set([a, b], physicalEntry(8));
    target.set([0xf8, 127, 55], at);
    const { changes, result } = migrate(target, old);
    expect(changes.find(c => c.label === 'Contact 9 · Shift 1')).toMatchObject({ from: 'Line 128', to: 'Normal assignment' });
    expect([...result.slice(at, at + 3)]).toEqual([0xfb, 127, 55]);
  });

  it('preserves encoder data, non-button assignments and unrecognized active destinations', () => {
    const target = ngDemo().data, old = demoBlock(), at = ngContact(8);
    target.set([0xfa, 128, 8], at);
    for (const i of [1, 2, 5, 8]) old.set([0x89, 0x7f], physicalEntry(i));
    const { result, skipped } = migrate(target, old);
    for (const i of [1, 2, 5, 8]) {
      expect(result.slice(ngContact(i), ngContact(i) + 3)).toEqual(target.slice(ngContact(i), ngContact(i) + 3));
    }
    expect(skipped.join()).toMatch(/Contact 3 .*momentary.*Contact 6 .*momentary.*Contact 9 .*virtual/);
  });

  it('skips special actions on either end of a route, including the unshifted fallback', () => {
    const target = ngDemo().data, old = demoBlock(), at = ngContact(8);
    old.set([0x89, 10], physicalEntry(8));
    target.set([0xf8, 12, 13], at);
    const routes = () => [...migrate(target, old).result.slice(at, at + 3)];
    setNgFunction(target, 'layer', 9, 'profile');
    setNgFunction(target, 'layer', 13, 'generator');
    expect(routes()).toEqual([0xf8, 12, 13]);
    ngAdvanced.write(target, 0);
    expect(routes()).toEqual([0xf8, 9, 10]);
    assignOutput(old, 9, 'macro');
    keyboardShortcut(target, 10, 7, 0);
    expect(routes()).toEqual([0xf8, 12, 13]);
    old.set([0xff, 0xff], physicalEntry(8));
    assignOutput(target, 8, 'system');
    expect(routes()).toEqual([0xf8, 12, 13]);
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
