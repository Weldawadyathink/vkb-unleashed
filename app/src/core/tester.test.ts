import { describe, expect, it } from 'vitest';
import { fieldValue, hatName, MAX_RECORDS, reportFormats, Tester } from './tester';

const collections = [{
  usagePage: 1, usage: 4,
  inputReports: [{ reportId: 1, items: [
    { reportSize: 4, reportCount: 1, isConstant: true },
    { reportSize: 12, reportCount: 2, usages: [0x10030, 0x200ba], logicalMinimum: -2048, logicalMaximum: 2047 },
    { reportSize: 4, reportCount: 1, usages: [0x10039], logicalMinimum: 1, logicalMaximum: 8, hasNull: true },
    { reportSize: 1, reportCount: 8, isRange: true, usageMinimum: 0x90001, usageMaximum: 0x90008 },
  ] }],
  featureReports: [{ reportId: 89, items: [{ reportSize: 8, reportCount: 128 }] }],
  children: [{ usagePage: 1, usage: 4, inputReports: [{ reportId: 1, items: [{ reportSize: 1, reportCount: 8 }] }] }],
}, { usagePage: 1, usage: 6, inputReports: [{ reportId: 9 }] }];

describe('standalone input tester', () => {
  it('uses flattened descriptors, padding, signed axes, hats and button ranges', () => {
    const formats = reportFormats(collections);
    expect(formats.map(x => [x.bits, x.accessible])).toEqual([[40, true], [1024, false], [0, false]]);
    const t = new Tester('USB', formats);
    t.usb(9, new Uint8Array(4), 9);
    t.usb(1, new Uint8Array(4), 10);
    expect(t.rejected).toBe(1);
    expect(t.frames).toBe(0);
    t.usb(1, new Uint8Array([0x0f, 0x80, 255, 0x27, 0x41]), 12);
    expect(t.axes.map(a => [a.name, a.value])).toEqual([['X', -2048], ['Rudder', 2047]]);
    expect(t.buttons.filter(b => b.held).map(b => b.name)).toEqual(['Button 1', 'Button 7']);
    expect(t.hats).toEqual(['NE']);
    t.usb(1, new Uint8Array([0, 0, 0, 0x9f, 0]), 12.75);
    expect(t.hats).toEqual(['Centre']);
    expect(t.recent(1)[0]).toMatchObject({ label: 'Button 7', change: 'Release', duration: 0.75 });
    expect(t.axes[0].mean).toBe(-1024);
    expect(t.axes[0].fraction()).toBeCloseTo(0.5);
    expect(hatName(1, 0, 3)).toBe('E');
    expect(hatName(17, 0, 31)).toBe('17');
  });

  it('reads up to 32 bits at arbitrary alignment without treating the high bit as signed by default', () => {
    const b = new Uint8Array([0x80, 0x7f, 0, 0, 0x40]);
    expect(fieldValue(b, { offset: 7, width: 32, low: 0 })).toBe(0x800000ff);
    expect(fieldValue(b, { offset: 7, width: 32, low: -1 })).toBe(-2147483393);
    expect(fieldValue(b, { offset: 9, width: 32, low: -1 })).toBeUndefined();
  });

  it('bounds malformed layouts and ignores protected and ambiguous report IDs', () => {
    const formats = reportFormats([{ usagePage: 1, usage: 4, inputReports: [
      { reportId: 1, items: [{ reportSize: 1, reportCount: 1e9 }] },
      { reportId: 2, items: [{ reportSize: 8, reportCount: 4, usages: [0x70008], isArray: true }] },
      { reportId: 3 }, { reportId: 3 },
    ] }]);
    expect(formats.map(f => f.accessible)).toEqual([false, false, true, true]);
    const t = new Tester('USB', formats);
    for (let i = 1; i <= 4; i++) t.usb(i, new Uint8Array(63), 5);
    expect(t.frames).toBe(0);
  });

  it('retains edge history and a bounded trace even when taps are shorter than a rendered frame', () => {
    const t = new Tester('USB', reportFormats(collections));
    const data = new Uint8Array(5);
    t.capturing = true;
    for (let n = 0; n < 25000; n++) {
      data[4] = 1 - n % 2;
      t.usb(1, data, n);
    }
    expect(t.buttons[0]).toMatchObject({ held: false, hits: 12500, duration: 1 });
    expect(t.recent().length).toBe(256);
    expect(t.recent(2).map(e => e.change)).toEqual(['Release', 'Press']);
    expect(t.rate).toBe(1000);
    expect(t.recording.length).toBe(MAX_RECORDS);
    expect(t.capturing).toBe(false);
    expect(t.csv().split('\r\n')).toHaveLength(MAX_RECORDS + 1);
    let points = 0;
    t.trace(10000, 0, 1, () => points++);
    expect(points).toBeGreaterThan(550);
    expect(points).toBeLessThanOrEqual(610);
  });

  it('tracks fractional analog buttons and the browser gamepad range', () => {
    const gamepad = { axes: [-1, 0], buttons: [{ pressed: false, touched: true, value: 0.2 }] };
    const t = new Tester('Gamepad', [], gamepad);
    t.capturing = true;
    t.gamepad(gamepad, 2);
    gamepad.axes[0] = 1;
    gamepad.buttons[0] = { pressed: true, touched: true, value: 0.9 };
    t.gamepad(gamepad, 18);
    expect(t.buttons[0]).toMatchObject({ hits: 1, held: true, level: 0.9 });
    expect(t.axes[0].mean).toBe(0);
    expect(t.axes[0].max).toBe(1);
    expect(t.csv()).toContain('16.000,Gamepad,1 0,0.9');
  });
});
