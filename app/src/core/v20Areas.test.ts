import { expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { ngFixSettings, ngKeySettings, ngMouseSettings, ngPulseSettings, ngTrimSettings, povSettings, usbSettings } from './device';
import { chainSettings, matrixSettings, ngSystemAddress, spiSettings } from './ports';
import { ngAxis, ngAxisFields, ngContact, ngCurve, ngLayer, ngOutput, ngVirtual, ngVirtualFields } from './v20';
import { ngAreas, ngRestorePlan, ngWritePlan } from './v20Areas';
import { ngGripRecords } from './v20Grip';
import { routingFields, routingTables } from './v20Routing';
import { ngUnitAddress, ngUnitFields } from './v20Units';

it('restores table sections separately while preserving reserved bits across both records', () => {
  const b = ngExample(), original = b.slice(), copy = b.slice();
  for (const at of [0, 0x11, 0x1b, 0x22, 0x34, ngUnitAddress(23), ngUnitAddress(23) + 6, 3072 + 12, ngVirtual(0), ngVirtual(0) + 11,
    ngAxis(8) + 2, ngCurve(0), 3072 + 700, ngContact(127), ngLayer(127), ngLayer(128), ngOutput(0)]) copy[at] ^= 255;
  const first = ngRestorePlan(b, copy, ['Axis settings', 'Response curves']);
  expect(first.changed).toBe(3);
  expect(first.next[ngVirtual(0)]).toBe(0xf4);
  expect(first.next[ngAxis(8) + 2]).toBe(3);
  expect(first.next[ngCurve(0)]).toBe(127);
  expect(first.next[ngVirtual(0) + 11]).toBe(0);
  expect(first.next.slice(0, 3072)).toEqual(b.slice(0, 3072));
  expect(first.available).toHaveLength(5);
  const all = ngRestorePlan(b, copy, ngAreas);
  expect(all.issue).toBe('');
  expect(all.next[0]).toBe(0);
  expect(all.next[0x11]).toBe(255);
  expect(all.next[0x1b]).toBe(0);
  expect(all.next[0x22]).toBe(0);
  expect(all.next[0x34]).toBe(7);
  expect(all.next[ngUnitAddress(23)]).toBe(255);
  expect(all.next[ngUnitAddress(23) + 6]).toBe(0);
  expect(all.next[3072 + 12]).toBe(1);
  expect(all.next[3072 + 700]).toBe(0);
  expect(all.next[ngLayer(128)]).toBe(0);
  expect(all.next[ngLayer(127)]).toBe(255);
  expect(all.next[ngContact(127)]).toBe(255);
  expect(ngWritePlan(b, all.next)).toEqual({ global: 3, profile: 7 });
  expect(() => ngWritePlan(b, copy)).toThrow(/protected/);
  expect(b).toEqual(original);
});

it('the write masks cover the live metadata, route and axis controls including split fields', () => {
  const b = ngExample();
  b[7] = 0x22;
  const defs = [...ngFixSettings, ...ngKeySettings, ...ngMouseSettings, ...ngPulseSettings, ...ngTrimSettings,
    ...usbSettings(b), ...chainSettings(true), ...matrixSettings, ...ngSystemAddress, ...spiSettings(b),
    ...ngAxisFields(31), ...ngVirtualFields(b, 31), ...Object.values(ngUnitFields(23)),
    ...ngGripRecords.flatMap(r => r.fields), ...routingTables.flatMap(t => routingFields(b, t, 7)),
    ...Object.values(povSettings(b, 3)).flat()];
  for (const field of defs) {
    const values = field.choices ? Object.keys(field.choices).map(Number) : [field.min ?? 0, field.max ?? 1];
    for (const n of values) {
      if (field.read(b) === n) continue;
      const copy = b.slice();
      field.write(copy, n);
      expect(() => ngWritePlan(b, copy), field.label + ' · ' + n).not.toThrow();
    }
  }
});

it('flags empty or duplicate results before applying a mixed restore', () => {
  const b = ngExample();
  b.fill(0, 3072);
  b[ngCurve(0)] = 1;
  const copy = b.slice();
  copy[ngCurve(0)] = 0;
  copy[3072 + 3000] = 1;
  expect(ngRestorePlan(b, copy, ['Response curves']).issue).toMatch(/empty/);
});

it('allows logical inversion and source reversal while preserving the adjacent visibility bit', () => {
  const b = ngExample(), copy = b.slice();
  const at = ngAxis(31);
  copy[at] ^= 0xc0;
  copy[at + 1] ^= 0x80;
  expect(() => ngWritePlan(b, copy)).toThrow(/protected/);
  const { next } = ngRestorePlan(b, copy, ['Axis settings']);
  expect(next[at] ^ b[at]).toBe(0x80);
  expect(next[at + 1] ^ b[at + 1]).toBe(0x80);
  expect(ngWritePlan(b, next)).toEqual({ global: 0, profile: 2 });
});
