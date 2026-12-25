import { describe, expect, it } from 'vitest';
import { Tester, type ReportFormat } from './tester';
import { InputTiming, TIMING_WINDOW } from './timing';

const format = (id: number): ReportFormat =>
  ({ id, accessible: true, direction: 'Input', bits: 8, fields: [], usage: 'Joystick' });

describe('input delivery timing', () => {
  it('measures each report ID independently and uses intervals for the rate display', () => {
    const t = new Tester('USB', [format(1), format(2)]);
    const bytes = Uint8Array.of(3);
    t.usb(1, bytes, 0);
    t.usb(1, new Uint8Array(), 4);
    t.usb(3, bytes, 6);
    for (let i = 1; i <= 500; i++) t.usb(1, bytes, i);
    expect(t.rate).toBe(1000);
    t.usb(2, bytes, 500);
    t.usb(1, bytes, 501);
    t.usb(2, bytes, 525);
    expect(t.timing.size).toBe(2);
    expect(t.timing.get(1)?.summary()).toMatchObject({ count: 501, deviation: 0, mean: 1, median: 1 });
    expect(t.timing.get(2)?.summary()).toMatchObject({ count: 1, max: 25 });
  });

  it('reports population jitter, exact recent medians and half-open duration bands', () => {
    const t = new InputTiming();
    t.push(0);
    expect(t.summary()).toBeUndefined();
    t.push(1); t.push(4);
    expect(t.summary()).toMatchObject({ count: 2, mean: 2, median: 2, deviation: 1, max: 3, min: 1 });
    t.interrupt(); t.push(10000);
    for (const ms of [0, 0.5, 1.5, 6, 12, 25, 50, 100]) {
      t.interrupt(); t.push(0); t.push(ms);
    }
    expect(t.summary()).toMatchObject({ bands: [1, 2, 1, 1, 1, 1, 1, 1, 1], long: 2, count: 10, median: 4.5, p99: 100, p95: 100 });
  });

  it('excludes the gap while suspended without losing measurements or control samples', () => {
    const pad = { axes: [0], buttons: [] };
    const t = new Tester('Gamepad', [], pad);
    t.gamepad(pad, 0);
    t.gamepad(pad, 16);
    t.measure(false);
    t.gamepad(pad, 7000);
    t.measure(true);
    t.gamepad(pad, 8000);
    t.gamepad(pad, 8016);
    expect(t.frames).toBe(5);
    expect(t.timing.get(-1)?.summary()).toMatchObject({ count: 2, mean: 16, deviation: 0, long: 0 });
    expect(t.timing.get(-1)?.csv(-1)).toContain('2,Gamepad,16.000');
  });

  it('retains a bounded recent window in chronological order after multiple wraps', () => {
    const t = new InputTiming();
    let tick = 0;
    t.push(tick);
    for (let i = 0; i < TIMING_WINDOW * 4 + 1; i++) t.push(tick += 1000);
    for (let i = 1; i <= TIMING_WINDOW; i++) t.push(tick += i);
    const result = t.summary()!;
    expect(result.recent).toBe(TIMING_WINDOW);
    expect(result.median).toBe(1024.5);
    expect(result.p95).toBe(Math.ceil(TIMING_WINDOW * 0.95));
    expect(result.bands.reduce((a, b) => a + b, 0)).toBe(TIMING_WINDOW);
    const rows = t.csv(7).split('\r\n');
    expect(rows.length).toBe(TIMING_WINDOW + 1);
    expect(rows[1]).toBe('8194,7,1.000');
    expect(rows.at(-1)).toBe('10241,7,2048.000');
    t.push(NaN); t.push(1000000000); t.push(-10);
    expect(t.summary()!.count).toBe(result.count);
  });
});
