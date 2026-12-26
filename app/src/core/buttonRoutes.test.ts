import { describe, expect, it } from 'vitest';
import { CLASSIC_SIZE, NG_PAIR } from './block';
import { buttonRoutes, currentRoute, routeDescription } from './buttonRoutes';
import { logicBase, logicFields, setLogicType } from './logic';
import { demoBlock } from './mock';
import { assignPhysical, referencedLines } from './physical';
import { deviceReport, reportCsv } from './report';
import { reviewIssues } from './review';
import { logicalEntry, physicalEntry } from './schema';
import { field } from './testFields';

function modal(b: Uint8Array, index = 0, neutral = false) {
  setLogicType(b, index, 16);
  const { fields, output } = logicFields(b, index);
  field(output, 'Modal switch number').write(b, 4);
  field(fields, 'Positions').write(b, 4);
  field(fields, 'Shift layer').write(b, 1);
  field(fields, 'Neutral position').write(b, +neutral);
}

const get = (b: Uint8Array, line = 5) => buttonRoutes(b).get(line)!;
const lines = (b: Uint8Array, line = 5) => get(b, line).routes.map(r => r.line);
const live = (shifts: number, ...subShifts: number[]) => ({ tail: true, shift1: !!(shifts & 1), shift2: !!(shifts & 2), subShifts });

describe('modified button destinations', () => {
  it('matches the ButtonX example and reserves each optional pair independently', () => {
    const b = demoBlock(), at = physicalEntry(4);
    b.set([0x41, 0], at);
    expect(lines(b)).toEqual([5, 1, 2, 3]);
    for (const [shift, sub, expected] of [[0, 0, 5], [0, 7, 1], [1, 0, 2], [1, 7, 3]])
      expect(currentRoute(get(b), live(shift, sub))?.line).toBe(expected);
    expect(currentRoute(get(b), live(3, 7))).toBeUndefined();
    expect(currentRoute(get(b), { ...live(1), tail: false })).toBeUndefined();
    b[at] = 0x42;
    expect(lines(b)).toEqual([5, 1, 4, 5]);
    b.set([0x43, 123], at);
    expect(lines(b)).toEqual([5, 124, 125, 126, 127, 128]);
    for (const line of [124, 125, 126, 127, 128]) expect(referencedLines(b).has(line)).toBe(true);
    expect(currentRoute(get(b), live(2, 7))?.line).toBe(128);
  });

  it('uses just the assigned SubShift and respects plain off markers, pairs and old files', () => {
    const b = demoBlock();
    b.set([0x73, 127, 0x80 | 99, 127, 0x60, 0, 0x73, 100], physicalEntry(4));
    expect(lines(b)).toEqual([5, 128]);
    expect(currentRoute(get(b), live(3, 2, 5))?.line).toBe(5);
    expect(currentRoute(get(b), live(3, 3, 5))?.line).toBe(128);
    expect(lines(b, 6)).toEqual([6, 100, 6]);
    expect(currentRoute(get(b, 6), live(1, 7))?.line).toBe(100);
    expect(get(b, 8)).toBeUndefined();
    expect(get(b, 29)).toBeUndefined();
    expect(lines(b.slice(0, CLASSIC_SIZE))).toEqual([5, 128]);
    expect(buttonRoutes(new Uint8Array(NG_PAIR)).size).toBe(0);
  });

  it('resolves the fourth modal switch and its second bank without inventing a shifted neutral output', () => {
    const b = demoBlock();
    b.set([0x74, 0x80 | 61], physicalEntry(60));
    modal(b, 29);
    expect(get(b, 61).records).toEqual([29]);
    expect(lines(b, 61)).toEqual([62, 63, 64, 65, 66, 67, 68, 69]);
    expect(currentRoute(get(b, 61), live(1))).toBeUndefined();
    modal(b, 29, true);
    expect(lines(b, 61)).toEqual([61, 62, 63, 64, null, 66, 67, 68]);
    expect(routeDescription(b, null)).toContain('hardware');
    const classic = b.slice(0, CLASSIC_SIZE);
    expect(lines(classic, 61)).toEqual([]);
    expect(() => assignPhysical(classic, 9, 'modal')).toThrow('Classic');
    const older = b.slice();
    older.set([0x1f, 0x21], 8);
    expect(lines(older, 61)).toEqual([]);
    expect(() => assignPhysical(older, 9, 'modal')).toThrow('2.12.0');
    b[logicBase(29) + 1] = 255;
    expect(lines(b, 61)).toEqual([]);
    expect(get(b, 61).issues.join()).toContain('eight positions');
  });

  it('keeps ambiguous references visible and surfaces only new conflicts in Review', () => {
    const original = demoBlock(), b = original.slice();
    b.set([0x74, 0x80 | 121], physicalEntry(4));
    expect(reviewIssues(original, b).join()).toContain('Set up modal switch 4');
    expect(reviewIssues(b, b)).toEqual([]);
    modal(b);
    expect(reviewIssues(original, b).join()).toContain('line 129');
    modal(b, 1);
    expect(get(b)).toMatchObject({ routes: [], records: [0, 1] });
    expect(get(b).issues.join()).toContain('More than one');
    b[physicalEntry(4)] = 0x75;
    expect(get(b).issues.join()).toContain('1 to 4');
  });

  it('lists real destination outputs including overflow in the report without changing the profile', () => {
    const b = demoBlock();
    b.set([0x43, 125], physicalEntry(4));
    b.set([0x80 | 65, 255], logicalEntry(127));
    const saved = b.slice();
    const csv = reportCsv(deviceReport('Example', b, b, new Map()));
    expect(csv).toContain('Shift 1 + SubShift 7 → Line 128 · Button 66');
    expect(csv).toContain('Line 130 · Out of range');
    expect(b).toEqual(saved);
  });
});
