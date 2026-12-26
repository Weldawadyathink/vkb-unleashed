import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { curvePoints, gainCsv, outputGain, parseGains } from './curve';
import { ngAxis, ngContact, ngCurve, ngDifferences, ngLayer, ngVirtual } from './v20';
import { ngReviewIssues } from './v20Review';
import { ngWritePlan } from './v20Areas';
import { copyNgCurve, inUse, ngAssignedCurve, ngCurveState, ngCurveUses, setNgGain, setNgGains } from './v20Curves';

describe('V20 curve controls', () => {
  it('resolves enabled, disabled and button-controlled assignments from both tables', () => {
    const b = ngExample();
    b[ngVirtual(0) + 1] = 5;
    b[ngVirtual(31) + 1] = 13;
    b[ngAxis(5)] = 32 | 31;
    b.set([0x6c, 1, 0], ngContact(6));
    b.set([0x69, 31 | 7 << 5, 0 | 3 << 5], ngLayer(3));
    b.set([0x60, 0, 0, 0x69, 31 | 4 << 5, 0], ngContact(8));
    b.set([0x69, 1 | 6 << 5, 0], ngLayer(128));
    const uses = ngCurveUses(b);
    expect(uses.map(inUse)).toEqual([false, false, false, false, false, true, false, true]);
    expect(uses[5].assigned).toEqual([
      { axis: 1, enabled: false, outputs: [1] }, { axis: 32, enabled: true, outputs: [6, 32] },
    ]);
    expect(uses[5].switches).toEqual([{ table: 'contact', line: 7, axis: 1, kind: 1 }]);
    const changed = b.slice();
    setNgGain(changed, 7, 8, 109);
    expect(ngReviewIssues(b, changed)).toEqual(['Check all assignments for curve 8 · Switches on virtual 4.']);
    expect(uses[7].switches).toEqual([{ table: 'layer', line: 4, axis: 31, kind: 2 }]);
    expect(ngAssignedCurve(b, 31)).toBe(5);
    b[ngVirtual(0) + 1] = 4;
    expect(ngCurveUses(b)[4].switches[0].kind).toBe(1);
    expect(ngCurveUses(b)[7].switches[0].kind).toBe(2);
  });

  it('protects gains used by the second and third packed targets even when continuous processing is off', () => {
    const b = ngExample();
    b[ngVirtual(18) + 1] = 4;
    b[ngVirtual(30) + 1] = 6;
    b.set([0x6c, 0x60, 0xfe], ngLayer(127));
    const uses = ngCurveUses(b);
    expect(uses[4].switches).toEqual([{ table: 'layer', line: 128, axis: 19, kind: 1 }]);
    expect(uses[6].switches).toEqual([{ table: 'layer', line: 128, axis: 31, kind: 1 }]);
    expect(uses[0].switches).toHaveLength(0);
    for (const index of [4, 6]) expect(() => copyNgCurve(b, 7, index)).toThrow(/used by a button/);
    const changed = b.slice();
    setNgGain(changed, 6, 0, 54);
    expect(ngReviewIssues(b, changed)).toContain('Check all assignments for curve 7 · Switches on virtual 128.');
  });

  it('keeps shared activation, unused bytes and controller settings unchanged when editing gains', () => {
    const b = ngExample();
    b[ngVirtual(17) + 1] = 0xfe;
    const before = b.slice();
    expect(ngCurveState(b, 6).shape).toBe(0);
    setNgGains(b, 6, curvePoints(60));
    expect(ngCurveState(b, 6).shape).toBe(60);
    const csv = gainCsv(ngCurveState(b, 6).points);
    expect(parseGains(csv)).toEqual(curvePoints(60));
    setNgGain(b, 6, 0, outputGain(0, 1));
    setNgGain(b, 6, 9, outputGain(9, 0.5));
    expect(ngCurveState(b, 6).shape).toBeNull();
    expect(b[ngCurve(6)]).toBe(255);
    expect(b[ngCurve(6) + 9]).toBe(64);
    expect(ngWritePlan(before, b).global).toBe(0);
    expect(ngDifferences(before, b).every(i => i >= 3072 + 544 + 60 && i < 3072 + 544 + 70)).toBe(true);
  });

  it('rejects malformed values and refuses to replace gains used only by a button', () => {
    const b = ngExample();
    b[ngVirtual(3) + 1] = 11;
    b.set([0x6d, 10 | 7 << 5, 0], ngContact(1));
    setNgGain(b, 6, 5, 91);
    const before = b.slice();
    expect(() => copyNgCurve(b, 6, 6)).toThrow();
    expect(() => copyNgCurve(b, 6, 7)).toThrow(/used by a button/);
    expect(() => copyNgCurve(b, 6, 3)).toThrow(/enabled/);
    expect(() => copyNgCurve(b, 6, 8)).toThrow();
    expect(() => setNgGain(b, 7, 10, 50)).toThrow();
    expect(() => setNgGain(b, 7, 8, 256)).toThrow();
    expect(() => setNgGains(b, 4, [9])).toThrow();
    expect(() => setNgGains(b, 3, Array(10).fill(-1))).toThrow();
    expect(b).toEqual(before);
    copyNgCurve(b, 6, 4);
    expect(ngDifferences(b, before)).toEqual([ngCurve(4) + 5]);
    expect(b[ngCurve(4) + 5]).toBe(91);
  });
});
