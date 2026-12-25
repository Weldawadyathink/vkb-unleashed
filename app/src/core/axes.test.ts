import { describe, expect, it } from 'vitest';
import { axisWarnings, combineModes, outputSettings, partner, sensorSettings, setPartner, slots, zoneBase, zoneInfo, zoneSettings } from './axes';
import { copyCurve, curveChoice, curveMode, curveSlot, curveState, curveUsers, gainCsv, linkedCurve, parseGains, setCurvePoint, setCurveShape, setGain, setGains } from './curve';
import { demoBlock } from './mock';
import { reviewIssues } from './review';
import { curveBase, curveNumberAt, getBits, logicalAxisBase, physicalAxisBase } from './schema';
import { checkValues, field } from './testFields';

describe('logical and physical axes', () => {
  it('round trips both banks and rejects adjacent records', () => {
    const b = demoBlock();
    for (const n of slots) {
      checkValues(b, Object.values(outputSettings(b, n)).flat());
      checkValues(b, Object.values(sensorSettings(n)).flat());
      checkValues(b, [curveChoice(n)]);
    }
    for (const map of [logicalAxisBase, physicalAxisBase, curveNumberAt, curveBase, zoneBase]) {
      for (const n of [-1, 0.5, 16, NaN]) expect(() => map(n)).toThrow();
    }
    expect(logicalAxisBase(15)).toBe(0x652);
    expect(physicalAxisBase(15)).toBe(0x692);
    expect(curveNumberAt(15)).toBe(0x6b8);
    expect(() => zoneBase(8)).toThrow();
    expect(() => curveBase(8)).toThrow();
  });
  it('preserves split input flags, trim neighbors and the high bits of signed calibration', () => {
    const b = demoBlock(), at = physicalAxisBase(15), { main, trim, calibration } = sensorSettings(15);
    b.fill(0xff, at, at + 8); b.fill(0xff, 0x7cc, 0x7d0);
    field(main, 'Input type').write(b, 0);
    expect(b[at]).toBe(0xf7); expect(b[at + 3]).toBe(0x77);
    field(main, 'Input type').write(b, 5);
    expect(b[at]).toBe(0xff); expect(b[at + 3]).toBe(0xf7);
    field(trim, 'Virtual input axis').write(b, 1);
    expect([...b.slice(0x7cc, 0x7d0)]).toEqual([63, 252, 255, 255]);
    field(calibration, 'Zero offset · Bias').write(b, -4096);
    expect([...b.slice(at + 6, at + 8)]).toEqual([0, 240]);
    expect(reviewIssues(demoBlock(), b).join(' ')).toContain('Calibration values changed for sensors 16');
  });
  it('maps the combine menu to its actual codes and keeps motion and sign intact', () => {
    const b = demoBlock(), n = 15, a = logicalAxisBase(n);
    expect([1, 2, 3].map(k => combineModes.indexOf('BrakeV ' + k))).toEqual([8, 6, 7]);
    b[a + 5] = 0x87; b[a + 6] = 0x80;
    const fields = outputSettings(b, n).combine;
    field(fields, 'Combine mode').write(b, 8);
    field(fields, 'Maximum effect (%)').write(b, 100);
    expect(b[a + 5]).toBe(0xc7); expect(b[a + 6]).toBe(0xe4);
  });
  it('keeps the two meanings of the low deadzone byte separate, with no loops', () => {
    const b = demoBlock(), at = logicalAxisBase(15);
    b[at + 1] |= 0xa0;
    setPartner(b, 15, 0);
    expect(partner(b, 15)).toBe(0);
    expect(b[at + 3]).toBe(0);
    expect(outputSettings(b, 15).deadzones.some(d => d.label.endsWith('low (%)'))).toBe(false);
    expect(() => setPartner(b, 0, 15)).toThrow();
    expect(() => setPartner(b, 1, 15)).toThrow();
    expect(() => setPartner(b, 1, 1)).toThrow();
    setPartner(b, 15, null);
    expect(b[at + 3]).toBe(30);
    expect(b[at + 1] & 0xe0).toBe(0xa0);
  });
  it('keeps zone hysteresis and the reserved bit, with explicit limit switch positions', () => {
    const b = demoBlock(), at = zoneBase(7);
    b[at] = 0xc0; b[at + 1] = 0xff;
    checkValues(b, zoneSettings(b, 7));
    const f = zoneSettings(b, 7)[0];
    for (const [mode, encoded] of [[4, 7], [5, 3], [6, 6]]) {
      f.write(b, mode);
      expect(b[at]).toBe(0xc0 | encoded);
      expect(zoneInfo(b, 7)).toMatchObject({ first: 128, hysteresis: 5, length: mode === 6 ? 2 : 1 });
    }
    expect(axisWarnings(b).join()).toContain('beyond 128');
    f.write(b, 3);
    field(zoneSettings(b, 7), 'First virtual button').write(b, 101);
    expect(b[at + 1]).toBe(201);
    expect(zoneInfo(b, 7)).toMatchObject({ mode: 3, count: 2, end: 102 });
    b[zoneBase(0)] = 15; b[zoneBase(0) + 1] = 198;
    expect(axisWarnings(b).join()).toContain('overlap');
  });
});

describe('response curves', () => {
  it('assigns sensor 16 explicitly, edits only the selected curve, and preserves neighboring bits', () => {
    const b = demoBlock(), before = b.slice();
    expect(curveSlot(b, 15)).toBeNull();
    expect(() => setCurveShape(b, 15, 30)).toThrow();
    expect(() => setCurvePoint(b, 15, 0, 0.1)).toThrow();
    expect(b).toEqual(before);
    b[curveNumberAt(15)] = 0xf0;
    curveChoice(15).write(b, 8);
    setCurvePoint(b, 15, 9, 0.5);
    expect(curveState(b, 15)).toMatchObject({ index: 7, on: true });
    expect(b[0x10b]).toBe(64);
    expect(b[curveNumberAt(15)]).toBe(0xf8);
    expect(b.slice(0x10c, 0x30c)).toEqual(before.slice(0x10c, 0x30c));
  });
  it('makes independent copies of a linked shape and its flag', () => {
    const b = demoBlock();
    curveChoice(0).write(b, 6); setGain(b, 0, 1, 179);
    curveMode(5).write(b, 1);
    expect(curveUsers(b, 5)).toContain(0);
    expect(() => copyCurve(b, 0, 5)).toThrow();
    copyCurve(b, 0, 2);
    expect(curveSlot(b, 0)).toBe(2);
    expect(getBits(b, 13, 2, 1)).toBe(1);
    expect(curveState(b, 0).points[1]).toBe(179);
    setGain(b, 0, 1, 65);
    expect(b[curveBase(5) + 1]).toBe(179);
  });
  it('samples linked responses and round trips a checked gain CSV', () => {
    expect(linkedCurve(50)).toEqual(Array(10).fill(128));
    expect(linkedCurve(15, 80)[9]).toBe(128);
    expect(parseGains(gainCsv(linkedCurve(40, 100)))).toEqual(linkedCurve(40, 100));
    expect(() => parseGains(gainCsv(Array(10).fill(256)))).toThrow();
    expect(() => parseGains(gainCsv(Array(10).fill(1)).replace('30,1', '29,1'))).toThrow();
    expect(() => parseGains('10,-1')).toThrow();
    expect(() => linkedCurve(1, 101)).toThrow();
  });
  it('does not mutate on invalid shape, gain, imported array or index', () => {
    const b = demoBlock(), before = b.slice();
    for (const bad of [-1, 10, 1000, 0.42, NaN]) expect(() => setGain(b, 7, bad, 100)).toThrow();
    for (const bad of [-1, 256, NaN]) expect(() => setGain(b, 7, 9, bad)).toThrow();
    for (const bad of [[], Array(10), Array(10).fill(256), Array(11).fill(1)]) expect(() => setGains(b, 0, bad)).toThrow();
    expect(() => setCurveShape(b, 0, 101)).toThrow();
    expect(b).toEqual(before);
  });
});
