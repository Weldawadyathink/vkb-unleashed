import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { demoBlock } from './mock';
import { logicalAxisBase } from './schema';
import { CLASSIC_SIZE, loadBlockFile } from './block';
import { extraOutputs } from './extraOutputs';
import { ReportMonitor } from './input';
import { OutputRange } from './deadzones';
import { movedAxes, quickTravel } from './quickSetup';

function fixture() {
  const original = demoBlock();
  original[0x1e] = 8;
  for (const [i, usage] of [[8, 3], [9, 4]]) original.set([0x36, usage, 12], logicalAxisBase(i));
  const report = { reportId: 2, items: [
    { isConstant: true, reportCount: 1, reportSize: 4 },
    { reportCount: 2, reportSize: 12, logicalMinimum: 0, logicalMaximum: 4095, isAbsolute: true, usages: [0x10034, 0x10033] },
    { isConstant: true, reportSize: 4, reportCount: 1 },
  ] };
  const collections = [{ usagePage: 1, usage: 4, inputReports: [{ reportId: 1, items: [] }, { reportId: 8, items: [] }] },
    { usagePage: 1, usage: 4, inputReports: [report] }];
  const layout = { vendorId: 0x231d, productId: 0x0200, collections };
  return { original, layout, report };
}

it('follows actual bit positions, keeps each report independent and excludes stale channels', () => {
  const { original, layout } = fixture();
  const range = new OutputRange(original, layout);
  expect(range.hasExtra).toBe(true);
  expect(range.sample(2, new Uint8Array(3), 0)).toBe(false);
  expect(range.sample(2, new Uint8Array(5), 0)).toBe(false);
  expect(range.sample(12, new Uint8Array(4), 0)).toBe(false);
  expect(range.sample(2, Uint8Array.of(0x0f, 0x80, 0xff, 0x0f), 100)).toBe(true);
  expect(range.percent(original, 0)).toBeUndefined();
  expect(range.latest[8]).toBe(4095);
  expect(range.latest[9]).toBe(2048);
  expect(range.sample(1, new Uint8Array(63), 1700)).toBe(true);
  expect(range.stale(1800)).toBe(0x300);
  expect(range.sample(2, Uint8Array.of(0x0f, 0x80, 0xff, 0x0f), 1810)).toBe(false);
  expect(range.stale(1811)).toBe(0);
  expect(range.sample(2, new Uint8Array(4), 1900)).toBe(true);
  expect(range.samples[8]).toBe(3);
  expect(range.samples[0]).toBe(1);
  const travel = quickTravel(original, range);
  expect(travel[8]).toEqual({ low: 0, high: 100, value: 0, raw: 0, report: 2 });
  expect(movedAxes(travel).map(r => r.n)).toEqual([8, 9]);
});

it('does not assume an extra joystick based on a profile name, report ID or axis count alone', () => {
  const { original, layout, report } = fixture();
  expect(extraOutputs(original.slice(0, CLASSIC_SIZE), layout).size).toBe(0);
  expect(extraOutputs(original).size).toBe(0);
  expect(extraOutputs(original, { ...layout, vendorId: 4 }).size).toBe(0);
  for (const id of [1, 8, 12]) {
    report.reportId = id;
    expect(extraOutputs(original, layout).size).toBe(0);
  }
  report.reportId = 2;
  original[0x1e] = 0;
  expect(extraOutputs(original, layout).size).toBe(0);
  original[0x1e] = 8;
  report.items[1].isAbsolute = false;
  expect(extraOutputs(original, layout).size).toBe(0);
  report.items[1].isAbsolute = true;
  report.items[1].logicalMaximum = 2047;
  expect(extraOutputs(original, layout).size).toBe(0);
  report.items[1].logicalMaximum = 4095;
  layout.collections[1].usagePage = 0xff01;
  expect(extraOutputs(original, layout).size).toBe(0);
});

it('omits hidden, conflicting and duplicated usages even when other channels are usable', () => {
  const { original, layout, report } = fixture();
  original[logicalAxisBase(9)] &= ~32;
  const only = extraOutputs(original, layout).get(2)!;
  expect(only.axes.map(a => a.index)).toEqual([8]);
  original.set([0x36, 3, 12], logicalAxisBase(10));
  expect(extraOutputs(original, layout).size).toBe(0);
  original[logicalAxisBase(10)] = 0;
  original[0x1e] = 16;
  layout.collections.push({ usagePage: 1, usage: 4, inputReports: [{ ...report, reportId: 3 }] });
  expect(extraOutputs(original, layout).size).toBe(0);
  layout.collections[2].inputReports[0].reportId = 2;
  expect(extraOutputs(original, layout).size).toBe(0);
});

const file = process.env.VKB_PROFILE_DIR &&
  join(process.env.VKB_PROFILE_DIR, 'VKBsim Gunfighter MCG Ultimate Differential Braking.cfg');
if (file && existsSync(file)) {
  it('matches 10-bit brake outputs in the published MCG Ultimate profile to a simulated second joystick', () => {
    const b = loadBlockFile(new Uint8Array(readFileSync(file)));
    const { layout, report } = fixture();
    expect(extraOutputs(b, layout).size).toBe(0);
    report.items[1].logicalMaximum = 1023;
    const range = new OutputRange(b, layout);
    expect(range.hasExtra).toBe(true);
    expect(range.sample(2, Uint8Array.of(0xf0, 0x3f, 0, 0))).toBe(true);
    expect(quickTravel(b, range).slice(8, 10)).toEqual([
      { value: 0, low: 0, high: 0, raw: 0, report: 2 },
      { value: 100, low: 100, high: 100, raw: 1023, report: 2 },
    ]);
    expect(range.sample(2, Uint8Array.of(0, 0, 0xff, 0x03))).toBe(true);
    expect(movedAxes(quickTravel(b, range)).map(a => a.n)).toEqual([8, 9]);
  });
}

it('charts only coherent pairs and keeps independent clocks and statistics across joystick reports', () => {
  const { original, layout, report } = fixture();
  report.items[1].logicalMaximum = 1023;
  for (const i of [8, 9]) original[logicalAxisBase(i) + 2] = 10;
  const monitor = new ReportMonitor(undefined, extraOutputs(original, layout));
  const pair = monitor.additional.get(2)!;
  monitor.startCapture();
  monitor.accept(2, Uint8Array.of(0, 0, 0, 2), 0);
  monitor.accept(2, Uint8Array.of(0, 32, 0, 0), 25);
  monitor.accept(2, Uint8Array.of(0x80, 0, 0, 8), 50); // one value exceeds the 10-bit range
  monitor.accept(2, new Uint8Array(3), 90);
  for (let i = 0; i < 3000; i++) monitor.accept(1, new Uint8Array(63), 100 + i);
  expect(pair.indices).toEqual([8, 9]);
  expect(pair.count).toBe(2);
  expect([pair.mean[0], pair.mean[1], pair.squared[0]]).toEqual([256, 256, 131072]);
  expect([pair.min[0], pair.max[0], pair.min[1], pair.max[1]]).toEqual([0, 512, 0, 512]);
  expect([pair.latest[0], pair.latest[1]]).toEqual([0, 512]);
  const trace: number[][] = [];
  pair.traceOver(1000, (age, values, off) => trace.push([age, values[off], values[off + 1]]));
  expect(trace).toEqual([[25, 512, 0], [0, 0, 512]]);
  expect(monitor.joystickCount).toBe(3000);
  expect(monitor.rejected).toBe(2);
  expect(monitor.capture).toHaveLength(3004);
  expect(monitor.capture[2].bytes).toEqual(Uint8Array.of(0x80, 0, 0, 8));
});
