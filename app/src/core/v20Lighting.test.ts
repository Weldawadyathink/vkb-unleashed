import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { channelAt, channelFlags, channelMask, moveEvent, setRgb } from './lighting';
import { checkValues, field } from './testFields';
import { ngRestorePlan, ngWritePlan } from './v20Areas';
import { ngNamedChanges } from './v20Differences';
import { createNgLight, ngLight, ngLightAt, ngLightSettings } from './v20Lighting';

describe('V20 shared and profile lighting', () => {
  it.each([['controller', 32, 270], ['profile', 20, 3072 + 1016]] as const)(
    '%s uses six bytes per rule and 32 axis references', (table, count, start) => {
      const b = ngExample();
      const i = count - 1, at = start + 6 * i;
      expect(ngLightAt(b, table, 0)).toBe(start);
      expect(ngLightAt(b, table, i)).toBe(at);
      expect(() => ngLightAt(b, table, count)).toThrow();
      expect(() => ngLightAt(new Uint8Array(4096), table, i)).toThrow(/V20/);
      const original = b.slice();
      const fields = () => Object.values(ngLightSettings(b, table, i)).flat();
      const set = (label: string, n: number) => field(fields(), label).write(b, n);
      createNgLight(b, table, i);
      expect([...b.slice(at, at + 6)]).toEqual([219, 182, 5, 1, 0, 0]);
      for (let type = 0; type < 24; type++) {
        set('Trigger', type);
        expect(ngLight(b, table, i).type).toBe(type);
        checkValues(b, fields().filter(f => f.label !== 'Trigger'));
      }
      set('Trim axis', 32);
      expect(() => set('Trim axis', 33)).toThrow();
      set('Trigger', 8); set('Axis', 32);
      expect(b[at + 4]).toBe(32);
      set('Trigger', 16); set('Profile number', 9);
      expect([...b.slice(at + 3, at + 5)]).toEqual([32, 8]);
      set('Trigger', 17); set('Switch position', 8); set('Cyclic switch', 15);
      set('Invert event', 1); set('Alternative color', 2); set('LED number', 127); set('External indication', 1);
      set('Light mode', 3); set('Color mode', 2); setRgb(b, at, 0, [7, 0, 0]); setRgb(b, at, 9, [0, 0, 7]);
      expect([...b.slice(at, at + 6)]).toEqual([7, 128, 79, 0xb1, 0xef, 0xff]);
      expect(ngLight(b, table, i)).toMatchObject({ type: 17, inverted: true, led: 127, c1: [7, 0, 0], c2: [0, 0, 7] });
      expect(b.slice(0, at)).toEqual(original.slice(0, at));
      expect(b.slice(at + 6)).toEqual(original.slice(at + 6));
      expect(ngWritePlan(original, b)).toEqual(table === 'controller' ? { global: 6, profile: 0 } : { global: 0, profile: 6 });
      expect(ngNamedChanges(original, b)).toContainEqual(expect.objectContaining({ label: 'Cyclic switch', to: '15' }));
      expect(() => createNgLight(b, table, i, 0)).toThrow();
      createNgLight(b, table, 0, i);
      expect(b.slice(start, start + 6)).toEqual(b.slice(at, at + 6));
    });

  it('applies both base masks independently of XT and preserves the two upper bits', () => {
    const b = ngExample();
    b[0x3b7] = 0xff;
    b[0x45] = 0xc0;
    const before = b.slice();
    expect(channelAt(b, 0)).toBe(0x3e);
    expect(channelAt(b, 7)).toBe(0x45);
    expect(() => channelAt(b, 8)).toThrow();
    expect(() => moveEvent(b, 0, 1)).toThrow();
    const flags = channelFlags(b, 7);
    checkValues(b, flags);
    flags[0].write(b, 1); flags[4].write(b, 1);
    expect(b[0x45]).toBe(0xd1);
    expect(channelMask(b, 7, 0)).toBe(1);
    expect(channelMask(b, 7, 1)).toBe(2);
    expect(channelMask(b, 8, 0)).toBe(7);
    expect(ngNamedChanges(before, b).map(s => s.label)).toEqual(['LED 7 color 1 Red', 'LED 7 color 2 Green']);
    expect(ngWritePlan(before, b)).toEqual({ global: 1, profile: 0 });
    b[0x45] &= 63;
    expect(() => ngWritePlan(before, b)).toThrow(/protected/);
    const restored = ngRestorePlan(before, b, ['Shared lighting']).next;
    expect(restored[0x45]).toBe(0xd1);
    expect(restored[0x3b7]).toBe(255);
  });

  it('restores profile lighting independently of the controller and the adjacent logic table', () => {
    const b = ngExample(), copy = b.slice();
    createNgLight(copy, 'controller', 0);
    createNgLight(copy, 'profile', 19);
    copy[3072 + 1136] = 0xee;
    const { next } = ngRestorePlan(b, copy, ['Profile lighting']);
    expect(ngLight(next, 'controller', 0).empty).toBe(true);
    expect(ngLight(next, 'profile', 19).type).toBe(1);
    expect(next[3072 + 1136]).toBe(0);
  });
});
