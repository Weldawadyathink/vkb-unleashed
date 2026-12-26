import { describe, expect, it } from 'vitest';
import { CAPTURE_LIMIT, inspectValue, parseInput, ReportMonitor, sameEditorReport, serviceReport } from './input';
import { MockStick } from './mock';

const packet = () => {
  const b = new Uint8Array(63);
  b[32] = b[34] = b[36] = b[38] = 8;
  b[46] = 0xa5;
  return b;
};

describe('input monitor', () => {
  it('ignores resting contacts for press selection and remembers a fast tap across unrelated events', () => {
    const m = new ReportMonitor(), b = packet();
    b[47] = 1;
    m.accept(1, b);
    expect(m.lastPress).toBeUndefined();
    b[62] = 128; m.accept(1, b);
    b[62] = 0; m.accept(1, b);
    for (let n = 0; n < 10; n++) m.accept(12, new Uint8Array(32).fill(n % 2 ? 0 : 255));
    expect(m.lastPress).toMatchObject({ control: 128, type: 'physical', value: 1 });
  });
  it('checks changes both ways from a resting baseline, including contacts initially closed', () => {
    const m = new ReportMonitor(), b = packet();
    b[47] = 1; b[62] = 128; m.accept(1, b);
    expect(m.contactRevision).toBe(0);
    b[47] = 2; m.accept(1, b);
    expect([...m.contactEdges.slice(0, 2)]).toEqual([2, 1]);
    expect(m.contactEdges[127]).toBe(0);
    b[47] = 1; m.accept(1, b);
    expect([...m.contactEdges.slice(0, 2)]).toEqual([3, 3]);
    b[47] = 2; m.accept(1, b);
    m.accept(12, new Uint8Array(32).fill(255));
    expect(m.contactRevision).toBe(4);
    expect(m.contactEdges[127]).toBe(0);
  });
  it('captures taps between render frames and resets independently of the USB buffers', () => {
    const m = new ReportMonitor(), b = packet();
    m.accept(1, b, 0);
    b[16] = b[48] = 128;
    m.accept(1, b, 1);
    b[16] = b[48] = 0;
    m.accept(1, b, 2);
    expect(m.presses[7]).toBe(1);
    expect(m.physicalPresses[15]).toBe(1);
    expect(m.snapshot().buttons.size).toBe(0);
    expect(m.recent().map(e => [e.type, e.value, e.time])).toEqual([
      ['physical', 0, 2], ['button', 0, 2], ['physical', 1, 1], ['button', 1, 1],
    ]);
  });

  it('handles all 128 bits and all layers independently', () => {
    const m = new ReportMonitor(), b = packet();
    b[31] = 128; b[47] = 1; b[44] = 0xff; b[45] = 0x80;
    m.accept(1, b);
    b.fill(0);
    b[15] = 128; b[17] = 2; b[35] = 128; b[48] = 0x32; b[49] = 0x54;
    m.accept(12, b);
    expect(m.snapshot()).toMatchObject({ buttons: new Set([128]), lines: new Set([1]), after: new Set([128]),
      logical: new Set([10]), booleans: new Set([32]), switches: [2, 3, 4, 5], subShifts: [1, 2, 3, 4, 5, 6, 7] });
  });

  it('computes streaming stability and range for all reports, while subsampling only the chart', () => {
    const m = new ReportMonitor();
    for (let n = 0; n < 3; n++) {
      const b = packet(); b[1] = n;
      m.accept(1, b, n);
    }
    expect([m.primary.min[0], m.primary.max[0], m.primary.mean[0], m.primary.squared[0]]).toEqual([0, 512, 256, 2 * 256 * 256]);
    let points = 0;
    m.primary.traceOver(10000, () => points++);
    expect(points).toBe(1);
  });

  it('keeps memory bounded under sustained input and records only on request', () => {
    const m = new ReportMonitor(), b = packet();
    m.accept(1, b, 0);
    expect(m.capture).toHaveLength(0);
    m.startCapture();
    for (let i = 1; i <= CAPTURE_LIMIT + 100; i++) {
      b[16] = i & 1;
      m.accept(1, b, i);
    }
    expect(m.recording).toBe(false);
    expect(m.capture).toHaveLength(CAPTURE_LIMIT);
    expect(m.capture[0].bytes[16]).toBe(1);
    expect(m.capture[1].bytes[16]).toBe(0);
    expect(m.events).toHaveLength(256);
    expect(m.recent(2).map(e => e.time)).toEqual([CAPTURE_LIMIT + 100, CAPTURE_LIMIT + 99]);
    let points = 0;
    m.primary.traceOver(10000, () => points++);
    expect(points).toBeLessThanOrEqual(600);
    m.startCapture();
    m.accept(18, new Uint8Array([1, 2]), 40);
    m.accept(18, new Uint8Array([3, 4]), 41);
    expect(m.csv()).toMatch(/0\.000,18,2,01 02\r\n1\.000,18,2,03 04/);
  });

  it('ignores truncated packets, validates service sizes and bounds raw probes', () => {
    const m = new ReportMonitor();
    m.accept(1, new Uint8Array(31));
    m.accept(12, new Uint8Array(15));
    expect(m.rejected).toBe(2);
    expect(m.reports).toBe(0);
    expect(() => parseInput(new Uint8Array(), 1)).toThrow(/Incomplete/);
    expect(serviceReport(new Uint8Array([19, 1, 100]))).toBeUndefined();
    expect(serviceReport(new Uint8Array([19, 8, 2, 15, 1, 255, 255]))).toMatchObject({ sequence: 8, values: [271, 65535] });
    const b = new Uint8Array(25);
    b.set([5, 6]); b[17] = 2;
    expect(serviceReport(b)).toMatchObject({ type: 'bus', modules: [1, null, null, null, null, null, null, null] });
    b.set([55, 0xfe, 0xff, 0, 0x80, 0xff, 0x7f]);
    expect(serviceReport(b)).toMatchObject({ values: [-2, -8192, 8191, 0, 0, 0, 0, 0] });
    expect(inspectValue(b.subarray(1), 0, 2, true, true)).toBe(-2);
    expect(inspectValue(b, 1, 2, false, false)).toBe(0xfeff);
    expect(inspectValue(b, 22, 4, true, true)).toBeUndefined();
    expect(inspectValue(b, -1, 2, true, true)).toBeUndefined();
  });

  it('taps a single EVO switch contact without releasing a held trigger or leaving a pressed line behind', async () => {
    const m = new ReportMonitor(), stick = new MockStick();
    const off = stick.onInput((id, data) => m.accept(id, data));
    try {
      stick.held.add(10);
      stick.report();
      const before = m.joystickCount;
      for (const n of [0, -1, 3.5, 10, 129, NaN]) stick.tap(n);
      expect(m.joystickCount).toBe(before);
      stick.tap(3);
      expect(m.joystickCount).toBe(before + 2);
      expect(m.contactEdges[2]).toBe(3);
      expect(m.contactEdges[9]).toBe(1);
      expect(m.lastPress?.control).toBe(3);
      expect([...stick.held]).toEqual([10]);
      expect([...m.snapshot().lines]).toEqual([10]);
    } finally { off(); await stick.close(); }
  });

  it('simulates inputs on demand and stops updates on unsubscribe', async () => {
    const m = new ReportMonitor(), stick = new MockStick();
    const off = stick.onInput((id, data) => m.accept(id, data));
    stick.axes[0] = 1;
    stick.held.add(9);
    stick.report();
    expect(m.snapshot().axes[0]).toEqual(4095);
    expect(m.snapshot().lines.has(9)).toBe(true);
    off(); const n = m.reports; stick.report();
    expect(m.reports).toEqual(n);
    await stick.close();
  });
});

it('can skip axis-only jitter in the button editor without hiding changed button or logic reports', () => {
  const last = packet(), now = last.slice();
  expect(sameEditorReport(1, undefined, now, true)).toBe(false);
  expect(sameEditorReport(1, last, now.subarray(0, 62), true)).toBe(false);
  for (let n = 0; n < now.length; n++) {
    now[n] ^= 1;
    expect(sameEditorReport(1, last, now, true)).toBe(n < 16);
    expect(sameEditorReport(12, last, now, true)).toBe(false);
    expect(sameEditorReport(1, last, now, false)).toBe(false);
    now[n] ^= 1;
  }
});
