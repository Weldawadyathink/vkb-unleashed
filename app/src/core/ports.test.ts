import { describe, expect, it } from 'vitest';
import { NG_PAIR, NG_RECORD, profileSizes } from './block';
import { chainSettings, matrixSettings, ngSystemAddress, spiSettings } from './ports';
import { profileDifferences } from './profileDifferences';
import { checkValues, field } from './testFields';

const count = (b: Uint8Array) => field(spiSettings(b), 'SPI2 registers / LEDs');

describe('SPI2 chain and controller ports', () => {
  for (const size of profileSizes) it('preserves unrelated fields in every SPI2 mode on ' + size + '-byte profiles', () => {
    const b = new Uint8Array(size).fill(0xff);
    for (let mode = 0; mode < 8; mode++) {
      b[0x12] = mode;
      const leds = mode === 2 || mode === 7;
      const max = leds ? 64 : 32;
      const setting = count(b);
      expect(setting.max).toBe(max);
      for (let n = 1; n <= max; n++) {
        setting.write(b, n);
        expect(setting.read(b)).toBe(n);
        expect(b[0x10]).toBe(!leds || n > 32 ? 255 : 191);
        expect(b[0x12]).toBe(((n - 1) << 3 & 255) | mode);
      }
      expect(() => setting.write(b, max + 1)).toThrow();
      expect(() => setting.write(b, 0)).toThrow();
      expect(b[0x13]).toBe(255);
    }
  });

  it('compares both modes independently and checks the current mode before touching any byte', () => {
    const original = new Uint8Array(4096);
    original[0x12] = 2;
    const setting = count(original);
    setting.write(original, 64);
    const button = original.slice();
    button[0x12] = 0xf9;
    expect(profileDifferences(original, button)).toContainEqual({
      area: 'Serial peripherals', label: setting.label, from: '64', to: '32',
    });
    expect(() => setting.write(button, 48)).toThrow();
    expect(button[0x12]).toBe(0xf9);
    expect(button[0x10]).toBe(64);
  });

  it('uses the adjacent sixth bit and a direct count in the V20 controller record', () => {
    const b = new Uint8Array(NG_PAIR).fill(0xaa);
    checkValues(b, [...spiSettings(b), ...ngSystemAddress, ...matrixSettings, ...chainSettings(true)]);
    const def = count(b);
    for (let n = 0; n < 64; n++) {
      def.write(b, n);
      expect(def.read(b)).toBe(n);
      expect(b[0x12]).toBe((n << 3 & 255) | 2);
      expect(b[0x13]).toBe(0xaa | n >> 5);
      expect(b[0x10]).toBe(0xaa);
    }
    expect(() => def.write(b, 64)).toThrow();
    for (const bit of chainSettings(true)) bit.write(b, 1);
    expect(b[0xe]).toBe(0xfa);
    ngSystemAddress[0].write(b, 253);
    ngSystemAddress[1].write(b, 46);
    expect([...b.slice(0x20, 0x22)]).toEqual([46, 253]);
    expect(b[0x32c]).toBe(0xaa);
    expect(b.subarray(NG_RECORD).every(v => v === 0xaa)).toBe(true);
  });
});
