import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { ngContact, ngDifferences, ngLayer } from './v20';
import { buttonRecord, ngButtonFields, ngButtonWarnings, ngFunction, ngOptions, setNgFunction, type NgTable } from './v20Buttons';

describe('V20 button tables', () => {
  for (const table of ['contact', 'layer'] as const) it('keeps every known single-record edit inside the selected ' + table, () => {
    for (const i of [0, 53, 127]) for (const key of ngOptions(table)) {
      const b = ngExample(), before = b.slice(), at = buttonRecord(table, i);
      expect(at).toBe(3072 + (table === 'contact' ? 2048 : 2528) + i * 3);
      setNgFunction(b, table, i, key);
      expect(ngFunction(b, table, i)).toBe(key);
      const selected = b.slice();
      setNgFunction(b, table, i, key);
      expect(ngDifferences(b, selected)).toEqual([]);
      for (const item of ngButtonFields(b, table, i)) {
        const values = item.choices ? Object.keys(item.choices).map(Number) :
          item.toggle ? [0, 1] : [item.min!, item.max!];
        for (const n of values) {
          const data = b.slice();
          item.write(data, n);
          expect(item.read(data), key + ' / ' + item.label).toBe(n);
          expect(ngFunction(data, table, i)).toBe(key);
          expect(ngDifferences(data, before).every(p => p >= at && p < at + 3)).toBe(true);
        }
        expect(() => item.write(b, -1)).toThrow();
      }
      expect(ngDifferences(b, before).every(p => p >= at && p < at + 3)).toBe(true);
    }
  });

  const field = (b: Uint8Array, table: NgTable, line: number, label: string) =>
    ngButtonFields(b, table, line).find(def => def.label === label)!;
  it('uses active-low Shift flags and one-based destinations, preserving other bits', () => {
    const b = ngExample(), at = ngContact(127);
    b.set([0xff, 255, 127], at);
    const set = (label: string, value: number) => field(b, 'contact', 127, label).write(b, value);
    set('Use Shift 1', 1);
    expect(b[at + 1]).toBe(127);
    set('Shift 1 destination', 2);
    set('Use Shift 2', 1);
    set('Shift 2 destination', 128);
    expect([...b.slice(at, at + 3)]).toEqual([0xfc, 1, 127]);
    set('Use Shift 1', 0);
    expect([...b.slice(at, at + 3)]).toEqual([0xfd, 1, 127]);
    set('Use Shift 1', 1);
    expect(() => set('Shift 1 destination', 129)).toThrow();
    expect(b[at + 1]).toBe(1);
  });

  it('crosses the byte boundary for axis indices without touching the alternate flag', () => {
    const b = ngExample(), at = ngLayer(5);
    b.set([0x1d, 0, 0x80], at);
    for (const [i, n] of [12, 21, 31].entries())
      field(b, 'layer', 5, 'Axis ' + (i + 1) + ' index').write(b, n);
    expect(b[at + 1] | b[at + 2] << 8).toBe(0x8000 | (31 << 10) | (21 << 5) | 12);
    expect(field(b, 'layer', 5, 'Alternate action').read(b)).toBe(1);
    setNgFunction(b, 'layer', 5, 'curves');
    field(b, 'layer', 5, 'Curve mode').write(b, 1);
    field(b, 'layer', 5, 'Curve 1').write(b, 8);
    field(b, 'layer', 5, 'Axis 1 index').write(b, 23);
    expect([...b.slice(at, at + 3)]).toEqual([0x69, 247, 0]);
  });

  for (const table of ['contact', 'layer'] as const) {
    it('separates three packed axis targets from two curve pairs on ' + table, () => {
      const b = ngExample(), at = buttonRecord(table, 127);
      const set = (label: string, n: number) => field(b, table, 127, label).write(b, n);
      const names = () => ngButtonFields(b, table, 127).map(item => item.label);
      for (const opcode of [0x6c, 0x1d, 0x1f, 0x2c, 0x2d, 0x11, 0x12, 0x13, 0x14]) {
        b.set([opcode, 0, 0x80], at);
        const before = b.slice();
        expect(names()).not.toContain('Curve 1');
        set('Axis 3 index', 31); set('Axis 2 index', 19); set('Axis 1 index', 5);
        expect(() => set('Axis 2 index', 32)).toThrow();
        before.set([0x65, 0xfe], at + 1);
        expect(b).toEqual(before);
      }
      b.set([0x6c, 0x65, 0xfe], at);
      set('Curve mode', 0);
      expect(b[at + 1]).toBe(0x65);
      set('Curve mode', 1);
      expect([...b.slice(at, at + 3)]).toEqual([0x6d, 0, 0]);
      expect(names()).not.toContain('Axis 3 index');
      set('Axis 2 index', 31); set('Curve 2', 8);
      expect(b[at + 2]).toBe(255);
      set('Curve mode', 0);
      expect([...b.slice(at, at + 3)]).toEqual([0x6c, 0, 0]);
    });

    it('round trips all supported pulse values and multipliers on ' + table, () => {
      const b = ngExample(), at = buttonRecord(table, 9);
      for (let mode = 0; mode < 8; mode++) {
        b.set([8 + mode, 0, 0xf5], at);
        const bits = mode === 4 || mode === 5 ? 6 : 7;
        const multiplier = field(b, table, 9, 'Multiplier');
        const value = field(b, table, 9, 'Generator value');
        const levels = 1 << (8 - bits);
        for (let m = 0; m < levels; m++) {
          for (let n = 1; n < (1 << bits); n++) {
            multiplier.write(b, m);
            value.write(b, n);
            expect(b[at + 1]).toBe((m << bits) + n - 1);
            expect(multiplier.read(b)).toBe(m);
            expect(value.read(b)).toBe(n);
          }
        }
        expect(() => multiplier.write(b, levels)).toThrow();
        expect(() => value.write(b, 1 << bits)).toThrow();
        expect(b[at + 2]).toBe(0xf5);
      }
    });
  }

  it('distinguishes the 6-bit and 7-bit pulse values and preserves their multipliers', () => {
    const b = ngExample(), at = ngContact(0);
    setNgFunction(b, 'contact', 0, 'generator');
    const set = (name: string, n: number) => field(b, 'contact', 0, name).write(b, n);
    set('Multiplier', 1);
    set('Generator value', 127);
    expect(b[at + 1]).toBe(254);
    set('Pulse mode', 4);
    expect(b[at + 1]).toBe(0);
    set('Multiplier', 1);
    set('Generator value', 63);
    expect(b[at + 1]).toBe(126);
    expect(() => set('Generator value', 64)).toThrow();
  });

  it('limits ButtonS, ButtonCS and Toggle to round-trippable targets, keeping spare bits and existing 128', () => {
    const b = ngExample(), at = ngContact(127);
    for (const [type, fieldName] of [[0xf0, 'Virtual button'], [0xf1, 'First virtual button'], [0x5a, 'Toggle button']] as const) {
      for (let raw = 0; raw < 256; raw++) {
        b.set([type, raw, type === 0xf1 ? 0xf6 : 0xfb], at);
        const target = field(b, 'contact', 127, fieldName);
        expect(target.read(b)).toBe((raw & 127) + 1);
        const warnings = ngButtonWarnings(b, 'contact', 127);
        expect(!!warnings.length).toBe((raw & 127) === 127);
        expect(() => target.write(b, 128)).toThrow();
        expect(b[at + 1]).toBe(raw);
        target.write(b, 127);
        expect(b[at + 1]).toBe((raw & 0x80) + 126);
        expect(ngButtonWarnings(b, 'contact', 127)).toEqual([]);
      }
    }
  });

  it('protects the ButtonCS switch selector and treats the last line as a valid source on either layer', () => {
    for (const table of ['contact', 'layer'] as const) {
      const b = ngExample(), at = buttonRecord(table, 127);
      setNgFunction(b, table, 127, 'cycleButton');
      expect([...b.slice(at, at + 3)]).toEqual([0xf1, 126, 0]);
      const get = (label: string) => field(b, table, 127, label);
      b.set([0xf1, 0xff, 0xff], at);
      expect(ngButtonWarnings(b, table, 127)).toHaveLength(2);
      expect(() => get('Cyclic switch').write(b, 8)).toThrow();
      get('Cyclic switch').write(b, 7);
      get('First virtual button').write(b, 100);
      expect(ngButtonWarnings(b, table, 127)).toEqual([]);
      expect([...b.slice(at, at + 3)]).toEqual([0xf1, 0xe3, 0xf6]);
    }
  });

  it('preserves the high bits and all 128 targets of ButtonD and complementary switches', () => {
    const b = ngExample(), at = ngContact(5);
    for (const [code, label] of [[0xf4, 'Master button'], [0x1b, 'Complementary button']] as const) {
      const get = (name: string) => field(b, 'contact', 5, name);
      b.set([code, 0xff, 0xfd], at);
      expect(get(label).read(b)).toBe(128);
      get(label).write(b, 2);
      if (code === 0x1b) {
        expect(get('Switch number').read(b)).toBe(6);
        get('Switch number').write(b, 8);
      }
      expect([...b.slice(at, at + 3)]).toEqual([code, 0x81, code === 0x1b ? 0xff : 0xfd]);
    }
    b.set([0xf3, 0xff, 0xfd], at);
    expect(ngFunction(b, 'contact', 5)).toBe('storedComplement');
    expect(ngButtonFields(b, 'contact', 5)).toEqual([]);
    expect(ngButtonWarnings(b, 'contact', 5)[0]).toMatch(/button 128 and switch value 5/);
    setNgFunction(b, 'contact', 4, 'dependent');
    expect([...b.slice(at, at + 3)]).toEqual([0xf3, 0xff, 0xfd]);
    setNgFunction(b, 'contact', 5, 'complement');
    expect([...b.slice(at, at + 3)]).toEqual([0x1b, 0, 0]);
  });

  it('keeps hidden or spare SubShift bits and only shows choices for the selected mode', () => {
    const b = ngExample(), at = ngContact(9);
    const get = (label: string) => field(b, 'contact', 9, label);
    for (const code of [0xf0, 0xf2]) {
      b.set([code, 0x9a, 0xfa], at);
      expect(get('SubShift number').read(b)).toBe(2);
      get('SubShift number').write(b, 7);
      get('Virtual button').write(b, 4);
      expect([...b.slice(at, at + 3)]).toEqual([code, 0x83, 0xff]);
    }
    get('Virtual button').write(b, 128);
    expect(b[at + 1]).toBe(0xff);
    for (const [label, bit] of [['Track as button', 128], ['SubShift mode', 8]] as const) {
      b.set([0x4c, 0x70, 0xde], at);
      expect(get('Without Shift').read(b)).toBe(0);
      get(label).write(b, 1);
      expect(get('With Shift 1')).toBeUndefined();
      expect(get('SubShift number').read(b)).toBe(1);
      expect(b[at + 1]).toBe(0x71 | bit);
      get('SubShift number').write(b, 6);
      get(label).write(b, 0);
      expect(b[at + 1]).toBe(0x76);
      expect(b[at + 2]).toBe(0xde);
      expect(get('With Shift 1').read(b)).toBe(6);
      expect(get('With Shift 2').read(b)).toBe(3);
    }
  });

  it('requires tracking for Shift 0 and keeps all unrelated mode bits', () => {
    const b = ngExample(), at = ngContact(4);
    const get = (label: string) => field(b, 'contact', 4, label);
    b.set([0x49, 0x7f, 0xdd], at);
    get('Shift number').write(b, 0);
    expect([...b.slice(at, at + 3)]).toEqual([0x48, 0xff, 0xdd]);
    expect(get('Track as button')).toBeUndefined();
    get('Shift mode').write(b, 1);
    get('Shift number').write(b, 2);
    expect(get('Track as button').read(b)).toBe(1);
    get('Track as button').write(b, 0);
    expect([...b.slice(at, at + 3)]).toEqual([0x4a, 0x7d, 0xdd]);
  });

  it('keeps active cyclic ranges within 1 through 127, with static output independent of the first button', () => {
    const b = ngExample();
    for (const table of ['contact', 'layer'] as const) {
      const at = buttonRecord(table, 127);
      const get = (label: string) => field(b, table, 127, label);
      for (let n = 2; n <= 8; n++) {
        b.set([0x18, 0xc8 + n - 1, 128], at);
        get('First virtual button').write(b, 128 - n);
        expect(get('Positions').max).toBe(n);
        expect(() => get('Positions').write(b, n + 1)).toThrow();
        expect(() => get('First virtual button').write(b, 129 - n)).toThrow();
        expect(ngButtonWarnings(b, table, 127)).toEqual([]);
        expect(b[at + 2]).toBe(256 - n);
        get('First virtual button').write(b, 0);
        expect(get('Positions').max).toBe(8);
        expect(b[at + 2]).toBe(128);
      }
    }
  });

  it('protects encoder pairs, shared generator data, the reserved tail and unsupported destinations', () => {
    const b = ngExample();
    b.set([0x61, 5, 5, 5, 0, 1], ngContact(126));
    b[ngContact(4)] = 0x20;
    const before = b.slice();
    expect(ngFunction(b, 'contact', 126)).toBe('encoder');
    expect(ngFunction(b, 'contact', 127)).toBe('continuation');
    expect(ngFunction(b, 'layer', 4)).toBe('storage');
    for (const i of [4, 126, 127]) expect(() => setNgFunction(b, 'contact', i, 'button')).toThrow(/spans/);
    expect(() => setNgFunction(b, 'layer', 4, 'button')).toThrow(/spans/);
    expect(() => setNgFunction(b, 'layer', 0, 'shift')).toThrow(/function/);
    expect(() => setNgFunction(b, 'layer', 128, 'profile')).toThrow();
    expect(() => setNgFunction(b.subarray(0, 4096), 'contact', 0, 'none')).toThrow();
    expect(ngDifferences(b, before)).toEqual([]);
  });
});

it('distinguishes line OFF from NoF without carrying the virtual handler bug into the physical record', () => {
  const b = ngExample();
  const physical = ngContact(121), virtual = ngLayer(121);
  b.set([0x7f, 5, 7], virtual);
  expect(ngFunction(b, 'layer', 121)).toBe('noFunction');
  expect(ngOptions('layer')).not.toContain('noFunction');
  expect(ngButtonWarnings(b, 'layer', 121)).toEqual([expect.stringMatching(/physical record/)]);
  const before = b.slice();
  expect(() => setNgFunction(b, 'layer', 121, 'noFunction')).toThrow(/layer/);
  expect(b).toEqual(before);
  setNgFunction(b, 'contact', 121, 'noFunction');
  before.set([0x7f, 255, 255], physical);
  expect(b).toEqual(before);
  expect(ngButtonWarnings(b, 'contact', 121)).toEqual([]);
  setNgFunction(b, 'contact', 121, 'none');
  before.set([0x2f, 0, 255], physical);
  expect(b).toEqual(before);
  b.set([0x70, 1, 255], virtual);
  expect(ngButtonWarnings(b, 'layer', 121)).toEqual([expect.stringMatching(/Virtual SubShift/)]);
  b[virtual] = 0x71;
  expect(ngFunction(b, 'layer', 121)).toBe('unknown');
  b[virtual] = 0x28;
  expect(ngButtonWarnings(b, 'layer', 121)).toEqual([expect.stringMatching(/Synchronize settings/)]);
});
