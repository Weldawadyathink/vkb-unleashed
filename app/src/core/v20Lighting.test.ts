import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { setRgb } from './lighting';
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
