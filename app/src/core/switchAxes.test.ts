import { describe, expect, it } from 'vitest';
import { demoProfile } from './demoProfiles';
import { axisInfo } from './input';
import { moduleAxisCount, moduleBase, moduleSlot } from './modules';
import { logicalAxisBase } from './schema';
import { planSwitches, switchSetup } from './switchAxes';

describe('SEM and STEM switch setup', () => {
  it('changes only module count, switch roles, targets and logical enable/visible bits', () => {
    const b = demoProfile('gnx').stock, before = b.slice(), at = moduleBase(1);
    expect(switchSetup(b, 1).ports.map(p => p.name)).toEqual(['Flaps', 'Landing gear']);
    for (const a of [3, 6, 7, 8, 9, 15]) {
      const other = a === 6 ? 5 : 6;
      const { next, changed, warnings } = planSwitches(b, 1, [a, other], false);
      const expected = before.slice();
      expected[at + 3] |= 2 << 5;
      expected[at + 8] = 1 | (a << 5) | (a & 8);
      expected[at + 9] = 1 | (other << 5);
      expected[logicalAxisBase(a)] |= 0x30;
      expected[logicalAxisBase(other)] |= 0x30;
      expect(next).toEqual(expected);
      expect(switchSetup(next, 1).ports.map(p => p.axis)).toEqual([a, other]);
      expect(changed).toBe(true);
      expect(warnings.some(w => w.includes('virtual controller'))).toBe(a >= 8);
      expect(planSwitches(next, 1, [a, other], false).changed).toBe(false);
    }
    expect(b).toEqual(before);
  });

  it('binds gear alone as slot two, clearing an inactive first role without changing its destination', () => {
    const b = demoProfile('gnx').stock, at = moduleBase(1);
    b[at + 8] = 0x73;
    const { next } = planSwitches(b, 1, [null, 3], false);
    expect(next[at + 8]).toBe(0x70);
    expect(next[at + 9]).toBe(0x61);
    expect(moduleAxisCount(1).read(next)).toBe(2);
    const back = planSwitches(next, 1, [null, null], false);
    expect(back.warnings).toHaveLength(1);
    expect(axisInfo(back.next, 3).enabled).toBe(true);
    expect(moduleAxisCount(1).read(back.next)).toBe(0);
    const hidden = planSwitches(next, 1, [null, null], true);
    expect(axisInfo(hidden.next, 3)).toMatchObject({ enabled: false, visible: false, sensor: 3 });
  });

  it('keeps custom module data and does not disable a shared sensor', () => {
    const b = demoProfile('stecs').stock;
    const at = moduleBase(2);
    b[at + 9] = 0xe7;
    const { next } = planSwitches(b, 2, [6], false);
    expect(switchSetup(next, 2).ports).toMatchObject([{ name: 'Up / down', axis: 6 }]);
    expect(next[at + 9]).toBe(0xe7);
    next[logicalAxisBase(7)] = 0x36;
    expect(axisInfo(planSwitches(next, 2, [null], true).next, 6).enabled).toBe(true);
    moduleSlot(2, 0)[0].write(next, 5);
    expect(() => planSwitches(next, 2, [null], true)).toThrow(/Custom bindings/);
  });

  it('refuses duplicate, claimed, incorrectly routed and invalid targets without partial changes', () => {
    const b = demoProfile('gnx').stock;
    b[logicalAxisBase(6)] = 7;
    b[logicalAxisBase(10) + 2] = 7;
    b[logicalAxisBase(1)] &= ~16;
    const original = b.slice();
    expect(() => switchSetup(b, 0)).toThrow(/SEM and STEM/);
    expect(() => planSwitches(b, 1, [0, 4], true)).toThrow(/in use/);
    expect(() => planSwitches(b, 1, [1, 4], true)).toThrow(/in use/);
    expect(() => planSwitches(b, 1, [6, null], true)).toThrow(/routed/);
    expect(() => planSwitches(b, 1, [5, 5], false)).toThrow(/different/);
    expect(() => planSwitches(b, 1, [5, 10], false)).toThrow(/precision/);
    expect(() => planSwitches(b, 1, [5, 16], true)).toThrow();
    expect(() => planSwitches(b, 1, [5], true)).toThrow(/each/);
    expect(b).toEqual(original);
  });
});
