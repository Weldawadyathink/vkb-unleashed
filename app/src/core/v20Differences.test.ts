import { expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { ngVirtual, ngAxis, ngOutput, ngLayer, ngContact, ngCurve } from './v20';
import { ngNamedChanges } from './v20Differences';
import { createEncoder } from './v20Encoder';
import { createGenerator } from './v20Generator';
import { ngGripRecords } from './v20Grip';
import { routingRecord } from './v20Routing';
import { ngUnitAddress } from './v20Units';

it('compares logical axes, both sides of circular deadzones, outputs, controllers and routing in their own formats', () => {
  const a = ngExample(), b = a.slice();
  b[29] = 120;
  b[ngAxis(31) + 3] = 50;
  b[ngVirtual(0) + 5] = 64;
  b[ngVirtual(0) + 3] = 31;
  b[ngOutput(127)] = 0x8a;
  b[ngCurve(7) + 9] = 180;
  b[ngUnitAddress(23)] = 1;
  b[routingRecord('Combine', 7).at] = 31;
  ngGripRecords[0].first.write(b, 34);
  expect(ngNamedChanges(a, b)).toEqual(expect.arrayContaining([
    { area: 'Controller · USB', label: 'Logical buttons', from: '0', to: '120' },
    { area: 'Logical axis 32', label: 'Anti-deadzone (%)', from: '0', to: '5' },
    { area: 'Logical button 128', label: 'Assignment', from: 'Auto · 128', to: 'Button 11' },
    { area: 'Input 1', label: 'Low deadzone (%)', from: '0', to: '—' },
    { area: 'Input 1', label: 'Paired axis', from: '—', to: '32' },
    { area: 'Combine 8', label: 'First axis', from: '1', to: '32' },
    { area: 'Folding trigger', label: 'First trigger line', from: '1', to: '34' },
    expect.objectContaining({ area: 'Controller · Unit 24', label: 'Unit type' }),
    expect.objectContaining({ area: 'Curve 8', to: expect.stringMatching(/180$/) }),
  ]));
});

it('decodes changes located only in the auxiliary records of an encoder or generator', () => {
  const a = ngExample();
  createEncoder(a, 126);
  createGenerator(a, 0);
  const b = a.slice();
  b[ngContact(127)] = 17;
  b[ngLayer(0)] = 244;
  expect(ngNamedChanges(a, b)).toEqual([
    { area: 'Physical 1', label: 'Bias (%)', from: '0', to: '-12' },
    { area: 'Physical 127', label: 'Modifier 2 first button', from: '126', to: '18' },
  ]);
});

it('leaves reserved and file-only data unnamed and handles every stored button code', () => {
  const a = ngExample(), b = a.slice();
  b[3]++;
  b[ngLayer(128)]++;
  b[ngVirtual(15) + 10]++;
  b[ngUnitAddress(20) + 7]++;
  expect(ngNamedChanges(a, b)).toEqual([]);
  for (let i = 0; i < 128; i++) {
    b[ngContact(i)] = 2 * i;
    b[ngLayer(i)] = 2 * i + 1;
  }
  expect(ngNamedChanges(a, b).length).toBeGreaterThan(128);
  expect(() => ngNamedChanges(a, a.slice(1))).toThrow(/pairs/);
});
