import { expect, it } from 'vitest';
import { NG_PAIR, NG_RECORD } from './block';
import { ngExample } from '../../tests/v20Peer';
import { ngAreas, ngRestoreMask, ngRestorePlan } from './v20Areas';
import { controllerMap, profileMap } from './v20Map';
import { ngAxis, ngContact, ngCurve, ngLayer, ngOutput, ngVirtual } from './v20';
import { ngUnitAddress } from './v20Units';
import { moduleBase } from './modules';
import { ngLightAt } from './v20Lighting';

it('covers both V20 records in order and labels every bit eligible for restore', () => {
  const all = [controllerMap, profileMap].flatMap((ranges, record) => {
    let next = 0;
    for (const r of ranges) {
      expect(r.start).toBe(next);
      expect(r.end).toBeGreaterThanOrEqual(r.start);
      next = r.end + 1;
      if (r.group === 'unknown') for (let at = r.start; at <= r.end; at++) {
        if (ngRestoreMask(at + record * NG_RECORD)) throw new Error('Unmapped restore byte ' + at);
      }
    }
    expect(next).toBe(NG_RECORD);
    return ranges.flatMap(r => Array<string>(r.end - r.start + 1).fill(r.name));
  });
  const data = ngExample();
  const labels: [number, string][] = [
    [moduleBase(7, data) + 23, 'External module 8'], [ngUnitAddress(23) + 6, 'Unit binding 24'],
    [ngLightAt(data, 'controller', 31) + 5, 'Shared lighting rule 32'], [ngLightAt(data, 'profile', 0), 'Profile lighting rule 1'],
    [ngVirtual(31) + 11, 'Virtual input 32'], [ngAxis(0), 'Logical axis 1'], [ngCurve(7) + 9, 'Response curve 8'],
    [ngContact(0), 'Physical contact 1'], [ngOutput(127) + 1, 'Logical output 128'],
    [ngLayer(127) + 2, 'Virtual button 128'], [ngLayer(128), 'Not decoded'], [NG_PAIR - 1, 'Not decoded'],
  ];
  for (const [at, label] of labels) expect(all[at]).toBe(label);
});

it('shows the exact protected bits retained in a full section restore without exposing a writable mask', () => {
  const data = ngExample(), other = data.map(value => value ^ 0xff);
  const restored = ngRestorePlan(data, other, ngAreas);
  expect(restored.issue).toBe('');
  const expected = data.map((v, i) => v ^ ngRestoreMask(i));
  expect(expected).toEqual(restored.next);
  expect(ngRestoreMask(0)).toBe(0);
  expect(ngRestoreMask(ngVirtual(0))).toBe(0xf4);
  expect(ngRestoreMask(ngLayer(128))).toBe(0);
  for (const bad of [-1, NG_PAIR, 0.5, NaN]) expect(() => ngRestoreMask(bad)).toThrow();
});
