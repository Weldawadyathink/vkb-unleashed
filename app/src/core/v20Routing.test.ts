import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { checkValues, field } from './testFields';
import { ngDifferences } from './v20';
import { routingFields, routingPlan, routingRecord, routingSummary, routingTables, type RoutingTable } from './v20Routing';

function editor(table: RoutingTable, index: number, b = ngExample()) {
  const defs = () => routingFields(b, table, index);
  const { at, size } = routingRecord(table, index);
  return { b, at, set: (label: string, n: number) => field(defs(), label).write(b, n),
    get: (label: string) => field(defs(), label).read(b),
    summary: () => routingSummary(b, table, index), bytes: () => [...b.slice(at, at + size)] };
}

describe('V20 axis routing', () => {
  it('targets exactly eight records per table with independent strides and no cross-record changes', () => {
    for (const [group, table] of routingTables.entries()) {
      const offset = [648, 704, 736][group], size = [6, 4, 6][group];
      for (let i = 0; i < 8; i++) {
        const b = ngExample(), before = b.slice(), at = 3072 + offset + size * i;
        expect(routingRecord(table, i)).toEqual({ at, size });
        const fields = routingFields(b, table, i);
        checkValues(b, fields);
        for (const f of fields) f.write(b, f.choices ? Object.keys(f.choices).length - 1 : f.max!);
        expect(ngDifferences(b, before).every(p => p >= at && p < at + size)).toBe(true);
      }
      expect(() => routingRecord(table, 8)).toThrow();
      expect(() => routingFields(new Uint8Array(4096), table, 0)).toThrow();
    }
  });

  it('packs both axis numbers and a ten-bit effect without resetting the combine tail', () => {
    const e = editor('Combine', 7);
    e.b.set([0, 0, 0, 248, 197, 132], e.at);
    e.set('First axis', 32); e.set('Second axis', 18); e.set('Effect (%)', 72.5);
    e.set('Combine type', 8); e.set('Direction', 1); e.set('Mode', 1);
    expect(e.bytes()).toEqual([63, 162, 213, 254, 197, 132]);
    expect(e.summary()).toMatchObject({ name: 'BrakeV 1', issues: [] });
    e.set('Second axis', 32);
    expect(e.summary().issues[0]).toMatch(/same axis/);
    expect(() => e.set('Effect (%)', 100.1)).toThrow();
  });

  it('edits NG zone input independently and preserves the high hysteresis bit until changed', () => {
    const e = editor('Zones', 7);
    e.b.set([0, 1, 0xe0, 139], e.at);
    e.set('Input axis', 32); e.set('Conversion', 3); e.set('Zones', 15); e.set('First virtual button', 115);
    expect(e.bytes()).toEqual([63, 229, 255, 139]);
    expect(e.summary().issues[0]).toMatch(/128/);
    e.set('Hysteresis (%)', 3);
    expect(e.bytes()).toEqual([255, 228, 255, 139]);
    e.set('Conversion', 6);
    expect(e.summary()).toMatchObject({ mode: 6, first: 115, count: 2, issues: [] });
    expect(e.bytes()).toEqual([198, 228, 255, 139]);
  });

  it('uses independent sign flags, separate 10-bit magnitudes and a zero-based target', () => {
    const e = editor('Thresholds', 3);
    e.b.set([128, 0xf0, 0, 0x80, 0, 0], e.at);
    e.set('Threshold mode', 2); e.set('Input type', 2); e.set('Input axis', 32);
    e.set('Low threshold (%)', -99.7); e.set('High threshold (%)', 62.5);
    e.set('First virtual button', 127); e.set('Hysteresis (%)', 2);
    expect(e.bytes()).toEqual([254, 246, 229, 255, 113, 74]);
    expect(e.summary()).toMatchObject({ count: 2, first: 127, issues: [] });
    e.set('Low threshold (%)', 71);
    expect(e.summary().issues[0]).toMatch(/exceeds/);
    e.b[e.at + 1] |= 8;
    expect(e.get('High threshold (%)')).toBe(-62.5);
    e.set('High threshold (%)', 80);
    expect(e.bytes()[1]).toBe(242);
    expect(() => e.set('Low threshold (%)', 0.01)).toThrow();
  });

  it('shows both sides of a shared button range and clears the conflict when disabled', () => {
    const z = editor('Zones', 0), t = editor('Thresholds', 7, z.b);
    z.set('Conversion', 3); z.set('Zones', 5); z.set('First virtual button', 12);
    t.set('Threshold mode', 2); t.set('First virtual button', 11);
    const plan = routingPlan(z.b);
    expect(plan).toHaveLength(24);
    expect(plan[8].issues).toEqual(['Shares virtual buttons with Thresholds 8.']);
    expect(plan[23].issues).toEqual(['Shares virtual buttons with Zones 1.']);
    t.set('Threshold mode', 0);
    expect(routingPlan(z.b).every(r => !r.issues.length)).toBe(true);
  });
});
