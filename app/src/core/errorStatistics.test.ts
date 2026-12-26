import { expect, it } from 'vitest';
import { readSensorLevels } from '../maintenance';
import { connectDemo } from '../session';
import { shortFrame } from './commands';
import { ErrorStatistics, sensorBand } from './errorStatistics';
import { serviceReport } from './input';
import { MockStick } from './mock';

it('decodes the level before applying the vendor display thresholds', () => {
  const bytes = new Uint8Array(25);
  bytes.set([5, 0, 1, 9, 10, 50, 51, 255, 0]);
  const result = serviceReport(bytes);
  if (result?.type !== 'bus') throw new Error('No bus readings');
  expect(result.sensors).toEqual([null, 0, 8, 9, 49, 50, 254, null]);
  expect(result.sensors.map(sensorBand)).toEqual(['', 'ok', 'ok', 'warn', 'warn', 'high', 'high', '']);
});

it('tracks samples, ignores absent channels, and lets a stale stream recover', () => {
  const stats = new ErrorStatistics();
  const f = new Uint8Array(63);
  f.set([5, 1, 3]); f[17] = 7;
  expect(stats.accept(1, f, 0)).toBe(false);
  expect(stats.accept(8, f.slice(0, 24), 0)).toBe(false);
  expect(stats.accept(8, f, 1)).toBe(true);
  f.set([5, 11, 0]); f[17] = 0;
  stats.accept(8, f, 10);
  const a = stats.snapshot(2000);
  expect(a.stale).toBe(false);
  expect(a.count).toBe(2);
  expect(a.sensors[0]).toEqual({ value: 10, peak: 10, count: 2, mean: 5 });
  expect(a.sensors[1]).toEqual({ value: null, peak: 2, count: 1, mean: 2 });
  expect(a.modules[0]).toEqual({ value: null, peak: 6, count: 1, mean: 6 });
  expect(a.modules[7]).toEqual({ value: null, peak: null, count: 0, mean: null });
  stats.accept(8, Uint8Array.of(19, 1, 1, 5, 0), 2510);
  expect(stats.snapshot(2510)).toMatchObject({ stale: true, encoders: [5] });
  stats.accept(8, f, 3000);
  expect(stats.snapshot(3001)).toMatchObject({ count: 3, stale: false });
  expect(a.count).toBe(2);
});

it('requires the entire one-time report prefix and never turns on streaming', async () => {
  const s = await connectDemo(), t = s.transport as MockStick;
  expect(() => shortFrame(t.token, 'sensorLevels', 1)).toThrow();
  expect(await readSensorLevels(s)).toEqual([0, 0, 0, 0, null, null, null, null]);
  expect(t.bus).toBe(false);
  const receive = t.receive.bind(t);
  let failed = 0;
  t.receive = async () => {
    const reply = await receive();
    if (reply[0] === 0x5a && reply[1] === 0xa5 && reply[2] === 0x88) reply[failed++] ^= 255;
    return reply;
  };
  for (let i = 0; i < 3; i++) await expect(readSensorLevels(s)).rejects.toThrow(/sensor reply/);
  expect(failed).toBe(3);
  expect(t.writes).toBe(0);
});
