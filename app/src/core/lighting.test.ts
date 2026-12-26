import { describe, expect, it } from 'vitest';
import { fromHex } from './bytes';
import { demoBlock, MockStick } from './mock';
import { ReportMonitor } from './input';
import { FRAME } from './protocol';
import { getBits, LED_EVENT_TYPES, ledEvent, setBits } from './schema';
import { logicBase, setLogicType } from './logic';
import {
  channelMask, createGauge, eventAt, eventSettings, gaugeAt, gaugeSettings, ledCount,
  ledFrame, lightingSettings, maskColor, matchesInput, moveEvent, newEvent, rgbValue, setRgb, type Lamp,
} from './lighting';
import { checkValues, field } from './testFields';

describe('LED rules', () => {
  it('uses only reported, valid condition inputs including inverted states', () => {
    const monitor = new ReportMonitor();
    const data = new Uint8Array(63);
    const event = { ...ledEvent(demoBlock(), 0), empty: false };
    const match = (type: number, param: number, inverted = false) =>
      matchesInput({ ...event, type, param, inverted }, monitor.snapshot());
    data[47] = 1;
    monitor.accept(1, data);
    expect(match(5, 1, true)).toBeUndefined();
    data[46] = 0xa5;
    data[44] = 5;
    monitor.accept(1, data);
    expect(match(5, 1)).toBe(true);
    expect(match(2, 0)).toBe(true);
    expect(match(2, 1)).toBe(false);
    expect(match(11, 1)).toBe(true);
    expect(match(11, 0)).toBe(false);
    expect(match(6, 4, true)).toBeUndefined();
    const map = new Uint8Array(48);
    map[0] = 8; map[31] = 128; map[35] = 32;
    monitor.accept(12, map);
    expect(match(6, 4)).toBe(true);
    expect(match(7, 128)).toBe(true);
    expect(match(7, 128, true)).toBe(false);
    expect(match(20, 30)).toBe(true);
    for (const [type, param] of [[5, 0], [6, 129], [7, 255], [11, 8], [20, 31], [20, 0]])
      expect(match(type, param, true)).toBeUndefined();
  });
  it('round trips all triggers, operand ranges, effect modes and packed colors', () => {
    const b = demoBlock();
    b[0x4f0] = 99;
    newEvent(b, 51);
    const at = eventAt(51);
    for (let type = 0; type < LED_EVENT_TYPES.length; type++) {
      field(eventSettings(b, 51).source, 'Trigger').write(b, type);
      expect(ledEvent(b, 51).type).toBe(type);
      const { source, effect } = eventSettings(b, 51);
      checkValues(b, [...source, ...effect]);
    }
    setRgb(b, at, 0, [7, 6, 5]); setRgb(b, at, 9, [4, 3, 2]);
    expect(ledEvent(b, 51)).toMatchObject({ mode: 1, type: 23, c1: [7, 6, 5], c2: [4, 3, 2] });
    expect(() => newEvent(b, 51)).toThrow();
    expect(() => newEvent(b, 52)).toThrow();
    expect(b[0x4f0]).toBe(99);
    b.set([0x7f, 0x20], 8);
    expect(ledCount(b)).toBe(32);
    expect(() => newEvent(b, 32)).toThrow();
  });
  it('keeps the split trigger and cyclic position independent and translates profile number', () => {
    const b = demoBlock(), at = eventAt(0);
    const set = (k: string, n: number) => field(eventSettings(b, 0).source, k).write(b, n);
    set('Alternative color', 2); set('Invert event', 1); set('Trigger', 17);
    b[at + 4] |= 16;
    set('Switch position', 8); set('Cyclic switch', 15);
    expect(b[at + 4]).toBe(255);
    expect(b[at + 3]).toBe(0xb1);
    set('Trigger', 16); set('Profile number', 9);
    expect(b[at + 4]).toBe(8);
  });
  it('respects masks, preserves release time, and reorders priority without modifying other records', () => {
    const b = demoBlock(), before = b.slice();
    expect(maskColor([3, 4, 5], channelMask(b, 0, 0))).toEqual([0, 0, 5]);
    expect(maskColor([3, 4, 5], channelMask(b, 0, 1))).toEqual([3, 0, 0]);
    expect(channelMask(b, 10, 0)).toBe(7);
    moveEvent(b, 0, 4);
    expect(ledEvent(b, 4).led).toBe(0);
    expect(ledEvent(b, 0).led).toBe(10);
    moveEvent(b, 4, 0);
    expect(b).toEqual(before);
    expect(lightingSettings[0].read(b)).toBe(3);
    b[0x5e0] |= 7;
    lightingSettings[0].write(b, 16);
    expect(b[0x5e0]).toBe(7);
  });
  it('keeps LED references attached when changing priority and leaves other operands alone', () => {
    const b = demoBlock(), a = logicBase(0), c = logicBase(1);
    setLogicType(b, 0, 5); setLogicType(b, 1, 14);
    b.set([0, 2, 4], a);
    b.set([0, 2, 4], c);
    setBits(b, a + 4, 0, 9, 7 | (7 << 6));
    setBits(b, c + 4, 0, 9, 0x1ff);
    const before = b.slice();
    moveEvent(b, 0, 4);
    expect([...b.slice(a, a + 3)]).toEqual([4, 2, 3]);
    expect(b.slice(c, c + 8)).toEqual(before.slice(c, c + 8));
    moveEvent(b, 4, 0);
    expect(b).toEqual(before);
  });
  it('edits all four gauge colors without changing the axis, neighboring bits or button extension', () => {
    const b = demoBlock(), at = gaugeAt(3);
    createGauge(b, 3);
    b[0x800] = 42; b[at + 5] |= 254;
    const fields = gaugeSettings(3);
    checkValues(b, fields);
    fields[0].write(b, 16);
    for (let i = 0; i < 4; i++) setRgb(b, at, 5 + 9 * i, [4 - i, 1 + i, 7]);
    for (let i = 0; i < 4; i++) expect(rgbValue(b, at, 5 + 9 * i)).toEqual([4 - i, 1 + i, 7]);
    expect(b[at + 5]).toBe(255);
    expect(getBits(b, at, 0, 5)).toBe(16);
    expect(b[0x800]).toBe(42);
  });
});

describe('temporary lighting', () => {
  // Published VKB "Protocol for LEDs control", test sample for LEDs 12, 13, 18.
  const lamps: Lamp[] = [
    { led: 12, c1: [0, 0, 0], c2: [3, 0, 0], mode: 1, colorMode: 1 },
    { led: 13, c1: [0, 3, 0], c2: [0, 0, 0], mode: 2, colorMode: 0 },
    { led: 18, c1: [0, 0, 0], c2: [5, 0, 0], mode: 4, colorMode: 1 },
  ];
  it('matches the official byte vector and uses the modern header starting at 2.08.5', () => {
    const report = ledFrame(lamps, 0x2084, [0x26, 0x0c]);
    expect(report.length).toBe(FRAME);
    expect(report.slice(0, 19)).toEqual(fromHex('a50a bba2 260c 03 0c000624 0d180008 12000a30'));
    expect(ledFrame(lamps, 0x2085).slice(0, 7)).toEqual(fromHex('a50a 00000000 03'));
  });
  it('enforces packet size and distinct valid LED numbers', () => {
    const bulk = Array.from({ length: 31 }, (_, led) => ({ ...lamps[0], led }));
    expect(() => ledFrame(bulk, 0x220c)).toThrow();
    expect(ledFrame(bulk.slice(0, 30), 0x220c)[123]).toBe(29);
    expect(() => ledFrame([lamps[2], lamps[2]], 0x220c)).toThrow();
    expect(() => ledFrame([{ ...lamps[0], led: 128 }], 0x220c)).toThrow();
    expect(() => ledFrame([{ ...lamps[0], c1: [8, 0, 0] }], 0x220c)).toThrow();
  });
  it('writes only volatile state in the simulator', async () => {
    const t = new MockStick(), before = t.flash.slice();
    await t.send(ledFrame(lamps, 0x220c));
    expect(t.lamps.get(18)).toEqual(fromHex('000a30'));
    expect(t.writes).toBe(0);
    expect(t.flash).toEqual(before);
  });
});
