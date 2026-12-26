import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { field, checkValues } from './testFields';
import { ngContact, ngDifferences, ngLayer } from './v20';
import { ngFunction, setNgFunction } from './v20Buttons';
import { createEncoder } from './v20Encoder';
import { createGenerator, generatorFields, generatorStatus, removeGenerator, restoreGenerator } from './v20Generator';

describe('V20 axis generators', () => {
  it('updates just the physical and matching virtual records, even at the last line', () => {
    for (const line of [0, 1, 32, 126, 127]) {
      const b = ngExample(), p = 3072 + 2048 + line * 3, v = 3072 + 2528 + line * 3;
      setNgFunction(b, 'contact', line, 'mini');
      setNgFunction(b, 'layer', line, 'profile');
      const original = b.slice();
      createGenerator(b, line);
      expect(ngFunction(b, 'layer', line)).toBe('storage');
      const fields = generatorFields(b, line);
      checkValues(b, fields);
      const set = (label: string, n: number) => field(fields, label).write(b, n);
      set('Waveform', 2);
      set('Amplitude (%)', 91);
      set('Bias (%)', -100);
      set('Phase (°)', 360);
      set('Period', 127);
      set('Output axis', 32);
      set('Period multiplier', 1);
      set('EF', 2);
      set('Alternate action', 1);
      expect([...b.slice(p, p + 3)]).toEqual([0x22, 219, 223]);
      expect([...b.slice(v, v + 3)]).toEqual([156, 104, 255]);
      expect(ngDifferences(b, original).every(n => (n >= p && n < p + 3) || (n >= v && n < v + 3))).toBe(true);
      expect(() => set('Period', 0)).toThrow();
      expect(() => set('Bias (%)', -101)).toThrow();
      expect(() => set('Phase (°)', 361)).toThrow();
      expect(() => setNgFunction(b, 'layer', line, 'shift')).toThrow(/spans/);
      expect(() => createEncoder(b, line & ~1)).toThrow();
      removeGenerator(b, line);
      expect(ngFunction(b, 'contact', line)).toBe('button');
      expect(ngFunction(b, 'layer', line)).toBe('button');
      expect(() => set('Amplitude (%)', 0)).toThrow();
      restoreGenerator(b, line, original);
      expect(b).toEqual(original);
    }
  });

  it('refuses either encoder contact, shared virtual records and incomplete data', () => {
    const b = ngExample();
    createEncoder(b, 64);
    b[ngLayer(0)] = 0x60;
    const original = b.slice();
    for (const line of [0, 64, 65]) {
      expect(generatorStatus(b, line)).toBe('blocked');
      expect(() => createGenerator(b, line)).toThrow();
      expect(() => restoreGenerator(b, line, ngExample())).toThrow();
      expect(() => restoreGenerator(ngExample(), line, b)).toThrow();
    }
    expect(() => createGenerator(b.subarray(0, 4096), 2)).toThrow();
    expect(() => removeGenerator(b, 3)).toThrow();
    expect(() => createGenerator(b, 128)).toThrow();
    expect(b).toEqual(original);
  });

  it('reads signed bias and preserves unknown modes when adjusting the period', () => {
    const b = ngExample();
    b.set([0x27, 0x83, 0xff], ngContact(7));
    b.set([0xfb, 0x42, 0xff], ngLayer(7));
    const fields = generatorFields(b, 7);
    expect(field(fields, 'Output axis').read(b)).toBe(32);
    expect(field(fields, 'Bias (%)').read(b)).toBe(-5);
    expect(field(fields, 'Phase (°)').read(b)).toBe(322);
    field(fields, 'Period').write(b, 80);
    expect([...b.slice(ngContact(7), ngContact(7) + 3)]).toEqual([39, 131, 255]);
    expect([...b.slice(ngLayer(7), ngLayer(7) + 3)]).toEqual([251, 66, 161]);
  });
});
