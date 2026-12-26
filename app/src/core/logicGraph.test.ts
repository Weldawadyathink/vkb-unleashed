import { describe, expect, it } from 'vitest';
import { CLASSIC_SIZE } from './block';
import { ReportMonitor } from './input';
import { eventSettings, newEvent } from './lighting';
import { clearLogic, logicBase, logicExtension, logicFields, logicGroup, logicSignals, logicType, setLogicType } from './logic';
import { logicGraph, logicWarnings, signalLevel, truthTable } from './logicGraph';
import { planLogicEdit } from './logicOrder';
import { demoBlock } from './mock';
import { reviewIssues } from './review';
import { ledEvent, setBits } from './schema';
import { field } from './testFields';

function configure(b: Uint8Array, i: number, op: number) {
  setLogicType(b, i, op);
  return (label: string, n: number) => field(Object.values(logicFields(b, i)).flat(), label).write(b, n);
}

function routeLight(b: Uint8Array, i: number, record: number) {
  newEvent(b, i);
  field(eventSettings(b, i).source, 'Trigger').write(b, 20);
  field(eventSettings(b, i).source, 'Boolean record').write(b, record);
}

describe('Boolean connection checks', () => {
  it('detects direct and indirect feedback and leaves unrelated readers out of the loop', () => {
    const b = demoBlock();
    for (const [i, src] of [[0, 2], [1, 3], [2, 1], [3, 2], [4, 5]]) {
      const set = configure(b, i, 1);
      set('Input 1 layer', 6); set('Input 1 number', src);
    }
    const nodes = logicGraph(b);
    expect(nodes[1].consumers).toEqual([0, 3]);
    expect(nodes.filter(n => n.issues.length).map(n => n.index)).toEqual([0, 1, 2, 4]);
    expect(reviewIssues(b, b)).toEqual([]);
    clearLogic(b, 1);
    expect(logicWarnings(b)).toContain('Boolean 1 · Record 2 is off.');
    expect(logicGraph(b)[1].consumers).toEqual([0, 3]);
  });

  it('finds LED feedback, empty events and a detached illumination rule in the review', () => {
    const before = demoBlock(), b = before.slice(), set = configure(b, 6, 2);
    set('Input 1 layer', 7); set('Input 1 number', 52);
    expect(logicGraph(b)[6].issues.join()).toContain('LED event 52 is empty');
    routeLight(b, 51, 7);
    expect(logicGraph(b)[6].lights).toEqual([51]);
    expect(reviewIssues(before, b).join()).toContain('Feedback loop');
    clearLogic(b, 6);
    expect(reviewIssues(before, b).join()).toContain('inactive record');
    expect(logicWarnings(b.slice(0, CLASSIC_SIZE))).toEqual([]);
  });

  it('flags overlapping destinations by layer, overflows and duplicate switch numbers', () => {
    const b = demoBlock(), set = configure(b, 0, 5);
    set('Output layer', 1); set('Output number', 126); set('Consecutive outputs', 4);
    const other = configure(b, 1, 2);
    other('Output layer', 0); other('Output number', 127);
    expect(logicWarnings(b)).toEqual(['Boolean 1 · Output range extends past line 128.']);
    other('Output layer', 1);
    expect(logicGraph(b)[0].issues).toContain('Output overlaps record 2.');
    expect(logicGraph(b)[1].issues).toContain('Output overlaps record 1.');
    configure(b, 2, 16); const switch4 = configure(b, 3, 16);
    expect(logicGraph(b)[2].issues.join()).toContain('Modal switch number');
    switch4('Modal switch number', 2);
    expect(logicGraph(b)[2].issues).toEqual([]);
    const zone = configure(b, 4, 15);
    zone('Second threshold (%)', 4);
    expect(logicGraph(b)[4].issues.join()).toContain('threshold');
    zone('Reverse first threshold', 1);
    expect(logicGraph(b)[4].issues).toEqual([]);
  });

  it('reports unrepresentable sources without recursing into corrupt indices', () => {
    const b = demoBlock();
    configure(b, 0, 1)('Input 1 layer', 6);
    b[logicBase(0) + 2] = 255;
    const set = configure(b, 1, 16);
    set('Position layer', 6); set('Position number', 30); set('Positions', 8);
    expect(logicWarnings(b)).toHaveLength(2);
    expect(() => planLogicEdit(b, 0, 10, 'move')).toThrow(/range/);
    expect(() => logicGraph(new Uint8Array(b.length).fill(255))).not.toThrow();
  });

  it('predicts the untimed output for each combinational function and honors both inversions', () => {
    const b = demoBlock(), expected = ['','01','0001','0111','0110','00000001','01111111','01101001'];
    const signature = () => truthTable(b, 0).map(r => +r.result).join('');
    for (let op = 1; op <= 7; op++) {
      setLogicType(b, 0, op);
      expect(signature()).toBe(expected[op]);
    }
    const set = configure(b, 0, 2);
    set('Invert input 1', 1);
    expect(signature()).toBe('0100');
    set('Invert result', 1);
    expect(signature()).toBe('1011');
    setLogicType(b, 0, 8);
    expect(truthTable(b, 0)).toEqual([]);
  });

  it('distinguishes missing reports from released inputs across all supported layers', () => {
    const b = demoBlock();
    const set = configure(b, 0, 1);
    const report = new Uint8Array(63), after = new Uint8Array(48), monitor = new ReportMonitor();
    report[46] = 0xa5; report[47] = 1; report[44] = 5; after[0] = 1; after[16] = 1; after[32] = 1;
    const empty = monitor.snapshot();
    monitor.accept(1, report, 0);
    monitor.accept(12, after, 1);
    const live = monitor.snapshot();
    for (const n of [0, 1, 2, 4, 5, 6]) {
      set('Input 1 layer', n); set('Input 1 number', 1);
      const pin = logicSignals(b, 0)[0];
      expect(signalLevel(pin, empty)).toBeUndefined();
      expect(signalLevel(pin, live)).toBe(true);
      expect(signalLevel({ ...pin, number: 2 }, live)).toBe(false);
    }
  });
});

describe('Boolean record editing', () => {
  it('moves rows, inverses, groups and split timing together and relinks all covered operands', () => {
    const b = demoBlock();
    const first = configure(b, 0, 1);
    first('Input 1 layer', 6); first('Input 1 number', 2); first('Color group', 8); first('Enable timed output', 1);
    first('Pulse time (ms)', 248); first('Timing mode', 1); first('Invert input 1', 1);
    const second = configure(b, 1, 5);
    second('Input 3 layer', 6); second('Input 3 number', 1);
    const last = configure(b, 29, 16);
    last('Shift layer', 7); last('Shift number', 3);
    routeLight(b, 51, 1); routeLight(b, 50, 3);
    b[logicExtension(0) + 2] = 17;
    b[logicExtension(2) + 2] = 23;
    b[logicExtension(2) + 3] = 25;
    const saved = b.slice();
    const { next, inputs, events, records } = planLogicEdit(b, 0, 2, 'move');
    expect(b).toEqual(saved);
    expect([inputs, events, records]).toEqual([3, 2, 3]);
    expect(logicType(next, 0)).toBe(5); expect(logicType(next, 1)).toBe(0); expect(logicType(next, 2)).toBe(1);
    expect(logicSignals(next, 2)[0]).toMatchObject({ number: 1, inverted: true });
    expect(logicSignals(next, 0)[2].number).toBe(3);
    expect(logicSignals(next, 29)[1].number).toBe(2);
    expect(ledEvent(next, 51).param).toBe(3); expect(ledEvent(next, 50).param).toBe(2);
    expect(logicGroup(next, 2)).toBe(8);
    expect(next[logicExtension(2) + 3] & 31).toBe(25); expect(next[logicExtension(2) + 2]).toBe(23);
    expect(planLogicEdit(next, 2, 0, 'move').next).toEqual(saved);
  });

  it('does not rewrite unrelated positions, LED indices, unused operands or threshold data', () => {
    const b = demoBlock();
    const a = configure(b, 0, 2);
    a('Input 1 layer', 7); a('Input 1 number', 2);
    configure(b, 1, 3); configure(b, 3, 14);
    b[logicBase(3) + 2] = 1;
    setBits(b, logicBase(3) + 4, 6, 3, 6);
    const { next } = planLogicEdit(b, 0, 1, 'swap');
    expect(next[logicBase(1)]).toBe(1);
    expect(next.slice(logicBase(2))).toEqual(b.slice(logicBase(2)));
    expect(planLogicEdit(next, 1, 0, 'swap').next).toEqual(b);
    expect(() => planLogicEdit(b, 0, 1, 'copy')).toThrow(/inactive/);
    const copy = planLogicEdit(b, 0, 29, 'copy').next;
    expect(copy.slice(logicBase(29), logicBase(29) + 8)).toEqual(b.slice(logicBase(0), logicBase(0) + 8));
    expect(copy.slice(0, logicBase(29))).toEqual(b.slice(0, logicBase(29)));
  });

  it('moves complete modal ranges but rejects split ranges, unknown functions and invalid destinations', () => {
    const b = demoBlock(), set = configure(b, 15, 16);
    set('Position layer', 6); set('Position number', 2); set('Positions', 3);
    configure(b, 0, 2); configure(b, 1, 2);
    const before = b.slice();
    expect(() => planLogicEdit(b, 1, 4, 'move')).toThrow(/separate/);
    expect(() => planLogicEdit(b, 1, 2, 'swap')).toThrow(/separate/);
    expect(() => planLogicEdit(b, 0, 0, 'copy')).toThrow(/different/);
    expect(() => planLogicEdit(b, 0, 30, 'move')).toThrow();
    expect(() => planLogicEdit(b, 2, 0, 'swap')).toThrow(/active/);
    expect(b).toEqual(before);
    const move = planLogicEdit(b, 0, 5, 'move').next;
    expect(logicSignals(move, 15)[0]).toMatchObject({ number: 1, width: 3 });
    setBits(b, logicBase(6) + 5, 6, 5, 31);
    expect(() => planLogicEdit(b, 0, 7, 'move')).toThrow(/unknown/);
  });
});
