import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { checkValues, field } from './testFields';
import { ngContact, ngDifferences, ngLayer } from './v20';
import { ngFunction, setNgFunction } from './v20Buttons';
import { createEncoder, encoderPair, encoderRoute, encoderSettings, encoderWarnings,
  followNormal, restoreEncoderPair, splitEncoder } from './v20Encoder';

describe('V20 encoder pairs', () => {
  it('creates and splits each aligned pair, reserving both contacts and leaving other tables alone', () => {
    for (let i = 0; i < 128; i += 2) {
      const b = ngExample(), at = 3072 + 2048 + i * 3;
      const before = b.slice(), n = Math.min(125, i);
      expect(encoderPair(b, i)).toBe('available');
      createEncoder(b, i);
      expect([...b.slice(at, at + 6)]).toEqual([97, n, n, n, 0, 0]);
      expect(encoderPair(b, i)).toBe('encoder');
      expect(encoderPair(b, i + 1)).toBe('blocked');
      for (const j of [i, i + 1]) {
        expect(() => setNgFunction(b, 'contact', j, 'shift')).toThrow(/spans/);
        expect(() => createEncoder(b, j)).toThrow();
      }
      splitEncoder(b, i);
      expect([...b.slice(at, at + 6)]).toEqual([251, i, i, 251, i + 1, i + 1]);
      expect(ngDifferences(b, before).every(p => p >= at && p < at + 6)).toBe(true);
      restoreEncoderPair(b, i, before);
      expect(b).toEqual(before);
    }
  });

  it('does not take over shared generator storage or malformed records', () => {
    const b = ngExample();
    b[ngContact(1)] = 0x20;
    b[ngContact(2)] = 0x24;
    b[ngContact(5)] = 0x61;
    const initial = b.slice();
    for (const i of [0, 1, 2, 3, 4, 5]) {
      expect(() => createEncoder(b, i)).toThrow();
      expect(() => splitEncoder(b, i)).toThrow();
      expect(() => restoreEncoderPair(b, i, ngExample())).toThrow();
    }
    expect(() => restoreEncoderPair(ngExample(), 0, b)).toThrow();
    expect(() => createEncoder(b.subarray(0, 6143), 0)).toThrow();
    expect(() => createEncoder(b, 128)).toThrow();
    expect(b).toEqual(initial);
  });

  it('recognizes an encoder continuation even when that byte resembles another function', () => {
    const b = ngExample();
    createEncoder(b, 32);
    expect(b[ngContact(33)]).toBe(0x20);
    expect(ngFunction(b, 'contact', 33)).toBe('continuation');
    setNgFunction(b, 'layer', 33, 'button');
    expect(b[ngLayer(33)]).toBe(0xf8);
    b[ngContact(33)] = 0x61;
    expect(ngFunction(b, 'contact', 34)).toBe('aux');
  });

  const line = 2, at = ngContact(line);
  const route = (b: Uint8Array, slot: number) => encoderRoute(b, line, slot);
  const set = (b: Uint8Array, slot: number, suffix: string, value: number) => {
    const name = (slot ? 'Modifier ' + slot : 'Normal') + ' ' + suffix;
    field(route(b, slot).fields, name).write(b, value);
  };

  it('keeps matching Shift routes linked until one is changed, including high axis bits and packed rollover', () => {
    const b = ngExample();
    createEncoder(b, line);
    set(b, 0, 'output', 1);
    set(b, 0, 'axis', 32);
    set(b, 0, 'multiplier index', 15);
    expect([...b.slice(at, at + 6)]).toEqual([0x61, 254, 254, 254, 63, 0]);
    set(b, 1, 'axis', 8);
    expect(route(b, 1).matches).toBe(false);
    set(b, 0, 'axis', 9);
    set(b, 0, 'multiplier index', 0);
    expect([...b.slice(at, at + 6)]).toEqual([0x61, 127, 254, 127, 17, 0]);
    followNormal(b, line, 1);
    expect([...b.slice(at, at + 6)]).toEqual([0x61, 127, 127, 127, 21, 0]);
    expect(() => followNormal(b, line, 0)).toThrow();
    expect(() => followNormal(b, line, 3)).toThrow();
    for (const i of [0, 1, 2]) {
      checkValues(b, route(b, i).fields);
      for (let n = 1; n <= 32; n++) {
        set(b, i, 'axis', n);
        expect(route(b, i).fields[1].read(b)).toBe(n);
      }
    }
  });

  it('keeps disabled SubShifts mirrored, independent switched routes, and reserved bits', () => {
    const b = ngExample();
    b.set([0x60, 6, 6, 6, 0x40, 0xc3], at);
    expect(route(b, 2).fields).toEqual([]);
    set(b, 0, 'first button', 126);
    expect([...b.slice(at, at + 6)]).toEqual([0x60, 125, 6, 125, 0x40, 0xc3]);
    field(encoderSettings(b, line), 'SubShift 2 source').write(b, 3);
    expect(encoderWarnings(b, line)[0]).toMatch(/same SubShift/);
    field(encoderSettings(b, line), 'SubShift 1 source').write(b, 0);
    expect([...b.slice(at, at + 6)]).toEqual([0x60, 125, 125, 125, 0x40, 0xd8]);
    for (const mode of [0, 1, 2, 3]) {
      field(encoderSettings(b, line), 'Modifier source').write(b, mode);
      checkValues(b, encoderSettings(b, line));
      expect(b[at + 5]).toBe(0xd8);
    }
    field(encoderSettings(b, line), 'First source button').write(b, 127);
    expect(b[at + 5]).toBe(254);
    expect(route(b, 2).name).toBe('Virtual button 128');
    expect(() => set(b, 1, 'first button', 127)).toThrow();
    b[at + 5] = 255;
    expect(encoderWarnings(b, line)[0]).toMatch(/128/);
  });

  it('finds cyclic switches in both tables and keeps their positions independent', () => {
    for (const pos of [ngLayer(127), ngContact(80)]) {
      const b = ngExample();
      b.set([0x62, 0, 0, 0, 0x80, 0x81], at);
      expect(encoderWarnings(b, line)[0]).toMatch(/ID 2/);
      b.set([0x18, 0x12, 0], pos);
      expect(encoderWarnings(b, line)).toEqual([]);
      set(b, 0, 'first button', 73);
      expect([...b.slice(at, at + 6)]).toEqual([0x62, 72, 0, 0, 0x80, 0x81]);
      for (const slot of [0, 1, 2]) checkValues(b, route(b, slot).fields);
    }
  });
});
