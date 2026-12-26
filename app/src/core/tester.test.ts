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

it('keeps unaligned and signed HID fields equivalent to a bit-by-bit reader at every width', () => {
  const bytes = Uint8Array.of(0xde, 0x93, 0x5a, 0xef, 0xa4, 0x65, 0x72);
  for (let width = 1; width <= 32; width++) {
    for (let offset = 0; offset + width <= bytes.length * 8; offset++) {
      let expected = 0;
      for (let bit = 0; bit < width; bit++) {
        const pos = offset + bit;
        expected += ((bytes[pos >> 3] >> (pos & 7)) & 1) * 2 ** bit;
      }
      const data = bytes.subarray(0, Math.ceil((offset + width) / 8));
      expect(fieldValue(data, { offset, width, low: 0 })).toBe(expected);
      const sign = 2 ** (width - 1);
      expect(fieldValue(data, { offset, width, low: -sign })).toBe(expected >= sign ? expected - sign * 2 : expected);
    }
  }
});

it('tracks bit changes across full reports with padding, repeated states and interleaved hats', () => {
  const t = new Tester('USB', reportFormats([{ usagePage: 1, usage: 4, inputReports: [{ reportId: 1, items: [
    { reportSize: 1, reportCount: 2, usages: [0x90001, 0x90002] },
    { reportSize: 4, reportCount: 1, usages: [0x10039], logicalMinimum: 0, logicalMaximum: 7 },
    { reportSize: 1, reportCount: 2, usages: [0x90003, 0x90004] },
  ] }] }]));
  t.usb(1, Uint8Array.of(0xc3), 1);
  t.usb(1, Uint8Array.of(0xc3, 99), 2);
  t.usb(1, Uint8Array.of(0x04), 3);
  expect(t.buttons.map(b => [b.hits, b.duration, b.level])).toEqual(Array(4).fill([1, 2, 0]));
  expect(t.recent(5).map(e => e.label)).toEqual(['Button 4', 'Button 3', 'Hat 1', 'Button 2', 'Button 1']);
  expect(t.packets.get(1)?.bytes).toEqual(Uint8Array.of(4));
});

it('does not report a centre transition until a hat has moved', () => {
  const t = new Tester('USB', reportFormats(collections));
  t.usb(1, new Uint8Array([0, 0, 0, 0x9f, 0]), 1);
  expect(t.hats).toEqual(['Centre']);
  expect(t.recent()).toEqual([]);
  t.usb(1, new Uint8Array([0, 0, 0, 0x27, 0]), 2);
  t.usb(1, new Uint8Array([0, 0, 0, 0x9f, 0]), 3);
  expect(t.recent().map(e => e.change)).toEqual(['Centre', 'NE']);
});

it('leaves an axis without a sample blank until its own report arrives', () => {
  const t = new Tester('USB', reportFormats([{ usagePage: 1, usage: 4, inputReports: [1, 2].map(reportId => ({
    reportId, items: [{ reportSize: 8, reportCount: 1, usages: [0x1002f + reportId], logicalMinimum: 0, logicalMaximum: 255 }],
  })) }]));
  t.usb(1, Uint8Array.of(64), 1);
  t.usb(1, Uint8Array.of(80), 101);
  t.usb(2, Uint8Array.of(255), 201);
  const samples: number[] = [];
  t.trace(500, 1, 1, (_, v) => samples.push(v));
  expect(samples).toEqual([1]);
  const first: number[] = [];
  t.trace(500, 0, 0, (age) => first.push(age));
  expect(first).toEqual([200, 100, 0]);
});

const virtual = (reportId: number) => ({ usagePage: 1, usage: 4, inputReports: [{ reportId, items: [
  { reportSize: 8, reportCount: 2, usages: [0x10036], logicalMinimum: 0, logicalMaximum: 255 },
  { reportSize: 8, reportCount: 1, usages: [0x10039], logicalMinimum: 0, logicalMaximum: 7 },
  { reportSize: 1, reportCount: 128, isRange: true, usageMinimum: 0x90001, usageMaximum: 0x90080 },
] }] });

it('separates controls, counts and events across four identical virtual joystick layouts', () => {
  const t = new Tester('USB', reportFormats([1, 2, 3, 10].map(virtual)));
  expect(t.buttons).toHaveLength(512);
  expect(t.groups.map(g => [g.id, g.buttons.length, g.axes.length, g.hats.length])).toEqual([
    [1, 128, 2, 1], [2, 128, 2, 1], [3, 128, 2, 1], [10, 128, 2, 1],
  ]);
  const b = new Uint8Array(19);
  b[0] = 32; b[1] = 64; b[2] = 8;
  t.usb(1, b, 1);
  b[0] = 128; b[1] = 255; b[2] = 0; b[3] = 1; b[18] = 128;
  t.usb(10, b, 2);
  expect(t.buttons[0].held).toBe(false);
  expect(t.buttons[384]).toMatchObject({ name: 'Button 1 · 0x0A', held: true });
  expect(t.buttons[511]).toMatchObject({ name: 'Button 128 · 0x0A', held: true });
  expect(t.recent().map(e => e.label)).toEqual(['Button 128 · 0x0A', 'Button 1 · 0x0A', 'Hat 1 · 0x0A']);
  expect(t.axes[0]).toMatchObject({ name: 'Slider · 0x01', value: 32 });
  expect(t.axes[7]).toMatchObject({ name: 'Slider #2 · 0x0A', value: 255 });
  expect(t.hats).toEqual(['Centre', '—', '—', 'N']);
  b[3] = b[18] = 0;
  t.usb(1, b, 11);
  expect(t.buttons[511].held).toBe(true);
  t.usb(10, b, 33);
  expect(t.buttons[511]).toMatchObject({ held: false, duration: 31 });
});

it('does not rename the primary controls for raw or ambiguous secondary report IDs', () => {
  const duplicate = virtual(3);
  const t = new Tester('USB', reportFormats([virtual(1), duplicate, duplicate,
    { usagePage: 0xff00, inputReports: [{ reportId: 4, items: [{ reportSize: 8, reportCount: 1 }] }] }]));
  expect(t.buttons[0].name).toBe('Button 1');
  expect(t.groups).toHaveLength(1);
  expect(t.axes[1].name).toBe('Slider #2');
  t.usb(4, Uint8Array.of(2), 1);
  expect(t.packets.get(4)?.bytes).toEqual(Uint8Array.of(2));
});

it('leaves a gap when another report keeps arriving after a virtual axis stops updating', () => {
  const t = new Tester('USB', reportFormats([virtual(1), virtual(2)]));
  t.usb(1, new Uint8Array(19), 1);
  for (let n = 1; n <= 10; n++) t.usb(2, new Uint8Array(19), 1 + n * 50);
  const samples: number[] = [];
  t.trace(600, 0, 0, age => samples.push(age));
  expect(samples).toEqual([500, 450, 400, 350]);
});
