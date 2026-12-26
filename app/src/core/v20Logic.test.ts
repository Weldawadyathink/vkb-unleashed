import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { clearLogic, logicBase, logicFields, logicSignals, logicType, OPERATIONS, setLogicType } from './logic';
import { logicGraph, logicWarnings, truthTable } from './logicGraph';
import { planLogicEdit } from './logicOrder';
import { checkValues, field } from './testFields';
import { ngRestorePlan, ngWritePlan } from './v20Areas';
import { ngNamedChanges } from './v20Differences';
import { createNgLight, ngLightLink, ngLightSettings } from './v20Lighting';

const first = 3072 + 1136, last = first + 29 * 8;
const editor = (b: Uint8Array, i: number) => (name: string, value: number) =>
  field(Object.values(logicFields(b, i)).flat(), name).write(b, value);

describe('V20 Boolean records', () => {
  it('all 18 operations stay in their own eight bytes regardless of XT version markers', () => {
    const b = ngExample();
    b.fill(0xf7, 0x4f0, 0x4f0 + 240);
    b.fill(0xa3, 0x6ba, 0x6ba + 120);
    expect(logicBase(0, b)).toBe(first);
    expect(logicBase(29, b)).toBe(last);
    expect(() => logicBase(30, b)).toThrow();
    expect(() => clearLogic(b, 0, new Uint8Array(4096))).toThrow(/format/);
    for (const marker of [0, 0x22, 0xa1]) {
      b[9] = marker;
      b[last + 7] = 0xc0;
      const original = b.slice();
      for (let op = 1; op < OPERATIONS.length; op++) {
        setLogicType(b, 29, op);
        expect(logicType(b, 29)).toBe(op);
        expect((b[last + 5] >> 6) | (b[last + 6] & 7) << 2).toBe(op);
        const { fields, output, pulse, group } = logicFields(b, 29);
        expect(pulse.concat(group)).toEqual([]);
        if (!marker) checkValues(b, fields.concat(output));
        expect(ngWritePlan(original, b).global).toBe(0);
        expect(b[last + 3]).toBe(255);
        clearLogic(b, 29);
        expect(b.every((v, i) => v === original[i])).toBe(true);
      }
      expect(() => planLogicEdit(b, 2, 4, 'move')).toThrow(/V20/);
    }
  });

  it('reads high axis numbers, separate count modes and modal switches from the profile', () => {
    const b = ngExample(), original = b.slice();
    b[9] = 0xa1;
    setLogicType(b, 0, 15);
    const write = editor(b, 0);
    write('Input axis', 32); write('Hysteresis (%)', 3); write('Second threshold (%)', 90);
    write('Reverse first threshold', 1); write('Output layer', 1); write('Output number', 128);
    expect([...b.slice(first, first + 8)]).toEqual([127, 50, 90, 127, 0, 202, 3, 0]);
    expect(() => write('Input axis', 33)).toThrow();
    setLogicType(b, 1, 17); editor(b, 1)('Input axis', 32);
    setLogicType(b, 2, 13); editor(b, 2)('Separate count inputs', 1);
    expect(logicSignals(b, 2).map(s => s.name)).toEqual(['Count down', 'Reset', 'Count up']);
    setLogicType(b, 29, 16); editor(b, 29)('Position layer', 7);
    expect(logicWarnings(b)).toEqual([]);
    expect(ngNamedChanges(original, b)).toContainEqual(expect.objectContaining({ area: 'Boolean 1', label: 'Input axis', to: '32' }));
  });

  it('tracks cycles and both LED consumer tables without assuming a layer-7 input order', () => {
    const b = ngExample();
    for (const [table, n] of [['controller', 31], ['profile', 19]] as const) {
      createNgLight(b, table, n);
      const write = (name: string, value: number) => field(ngLightSettings(b, table, n).source, name).write(b, value);
      write('Trigger', 20); write('Boolean record', 30);
    }
    expect(logicGraph(b)[29].issues.join()).toMatch(/inactive/);
    expect(logicGraph(b)[29].lights.map(n => ngLightLink(n).label)).toEqual(['Shared rule 32', 'Profile rule 20']);
    expect(() => ngLightLink(52)).toThrow();
    setLogicType(b, 29, 2); setLogicType(b, 0, 1);
    const a = editor(b, 29), c = editor(b, 0);
    a('Input 1 layer', 6); a('Input 1 number', 1); a('Invert input 2', 1);
    expect(truthTable(b, 29).map(t => t.result)).toEqual([false, false, true, false]);
    c('Input 1 layer', 6); c('Input 1 number', 30);
    expect(logicWarnings(b).filter(s => s.includes('Feedback loop'))).toHaveLength(2);
    c('Input 1 layer', 7); c('Input 1 number', 52);
    expect(logicWarnings(b)).toEqual([expect.stringMatching(/unverified V20/)]);
  });

  it('restores only defined bits and leaves both neighbors and the controller alone', () => {
    const b = ngExample(), copy = b.slice();
    copy.fill(255, first - 1, last + 9);
    const result = ngRestorePlan(b, copy, ['Boolean rules']);
    expect(result.changed).toBe(240);
    expect(result.next[first - 1]).toBe(0);
    expect(result.next[last + 8]).toBe(0);
    expect(result.next[last + 7]).toBe(63);
    expect(ngWritePlan(b, result.next)).toEqual({ global: 0, profile: 240 });
    result.next[last + 7] ^= 128;
    expect(() => ngWritePlan(b, result.next)).toThrow(/protected/);
    clearLogic(result.next, 29, b);
    expect([...result.next.slice(last, last + 8)]).toEqual([0, 0, 0, 0, 0, 0, 0, 128]);
  });
});
