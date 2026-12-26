import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { V20Peer } from '../../tests/v20Peer';
import { logicSignals, logicTarget } from './logic';
import { logicGraph, logicWarnings, truthTable } from './logicGraph';
import { capabilities } from './metadata';
import { ngAdvanced } from './v20';
import { ngFunction } from './v20Buttons';
import { ngDemo } from './v20Demo';
import { readNgFile, writeNgFile } from './v20File';
import { canRestoreNg, openNg, saveNg } from './v20Library';
import { ngLight } from './v20Lighting';
import { routingPlan } from './v20Routing';
import { ngAllocation } from './v20Units';
import { NgRead } from './v20Usb';

it('builds a fresh V20 lesson with an encoder, one chord, a linked light and four zones', () => {
  const { data: b } = ngDemo();
  expect(ngAdvanced.read(b)).toBe(1);
  expect(ngAllocation(b)).toMatchObject({ warnings: [], blockers: [], changes: [] });
  expect(ngFunction(b, 'contact', 2)).toBe('shift');
  expect(ngFunction(b, 'contact', 4)).toBe('encoder');
  expect(ngFunction(b, 'contact', 5)).toBe('continuation');
  expect(logicSignals(b, 0).map(s => s.number)).toEqual([1, 2]);
  expect(truthTable(b, 0).map(r => r.result)).toEqual([false, false, false, true]);
  expect(logicTarget(b, 0)).toBe('Virtual 25');
  expect(logicGraph(b)[0].lights).toEqual([32]);
  expect(ngLight(b, 'profile', 0)).toMatchObject({ type: 20, param: 1, led: 9 });
  expect(logicWarnings(b)).toEqual([]);
  expect(routingPlan(b).filter(r => r.count)).toMatchObject([{ first: 29, count: 4, issues: [] }]);
  expect(readNgFile(writeNgFile(b)).data.slice(4)).toEqual(b.slice(4));
  b[29] = 88;
  expect(ngDemo().data[29]).toBe(32);
});

it('keeps a renamed example offline even when saving next to real backups', async () => {
  const read = await NgRead.read(new V20Peer(),
    capabilities({ values: { 8: 'NJoy32', 12: 'V20', 19: '#0185' }, version: 0x220c }), 0, () => {});
  expect(read.refusal).toBe('');
  const item = await saveNg({ ...ngDemo(), name: 'Try again' }, read);
  expect(openNg(item).demo).toBe(true);
  expect(item.mark).toBeUndefined();
  expect(await canRestoreNg(item, read)).toBe(false);
});
