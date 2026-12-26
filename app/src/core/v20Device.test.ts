import { describe, expect, it } from 'vitest';
import { firmwareWord, NG_PAIR, NG_RECORD, typeId } from './block';
import { hatRecord, ngFixSettings, ngKeySettings, ngMouseSettings, ngPulseSettings, ngTrimSettings, povOutput, povSettings, povWarnings, usbSettings } from './device';
import { maxMacro } from './outputs';
import { demoBlock } from './mock';
import { checkValues, field } from './testFields';

function sample() {
  const b = new Uint8Array(NG_PAIR);
  b.set([0x0c, 0x22, 0x11, 0xa1], 6);
  return b;
}

describe('controller record and hat routing', () => {
  it('uses the NG firmware word for USB, direction-key and macro options even with a nonzero marker', () => {
    const b = sample();
    expect(typeId(b)).toBe(0x11);
    expect(firmwareWord(b)).toBe(0x220c);
    expect(field(usbSettings(b), 'Minimum polling rate (Hz)')).toBeDefined();
    expect(field(usbSettings(b), 'External encoder virtualization')).toBeDefined();
    expect(field(povSettings(b, 0).main, 'Hat output').choices?.[6]).toBeDefined();
    expect(maxMacro(b)).toBe(118);
    b.set([0x90, 0x19], 6);
    expect(firmwareWord(b)).toBe(0x1990);
    expect(usbSettings(b).some(s => /Minimum polling|External encoder/.test(s.label))).toBe(false);
    expect(field(povSettings(b, 0).main, 'Hat output').choices?.[6]).toBeUndefined();
    expect(maxMacro(b)).toBe(32);
    const xt2 = demoBlock();
    xt2.set([0xfe, 0xca, 0x39, 0x21], 6);
    expect(typeId(xt2)).toBe(xt2[2]);
    expect(firmwareWord(xt2)).toBe(0x2139);
  });

  it('keeps V20 global fields inside the controller record and validates every visible option', () => {
    const b = sample();
    const all = [...usbSettings(b), ...ngFixSettings, ...ngKeySettings, ...ngPulseSettings, ...ngMouseSettings, ...ngTrimSettings];
    checkValues(b, all);
    for (const def of all) {
      const n = def.choices ? Math.max(...Object.keys(def.choices).map(Number)) : def.max!;
      def.write(b, n);
    }
    expect(b.subarray(NG_RECORD).some(Boolean)).toBe(false);
    expect(b[0xb]).toBe(0x7c);
    expect(b[0x24]).toBe(23);
    expect(b[0x25]).toBe(7);
    expect(b[0x34]).toBe(7);
    expect([...b.slice(0x37, 0x3d)]).toEqual(Array(6).fill(255));
    expect(b[0x1e]).toBe(28);
    expect(b[0x1a]).toBe(127);
    expect(b[0x10]).toBe(32);
    expect(b[0x327]).toBe(0);
    expect(all.some(item => item.label === 'User profile ID')).toBe(false);
  });

  it('decodes four six-byte records, preserves unknown bits and handles all 32 bound axes independently', () => {
    const b = sample();
    for (let i = 0; i < 4; i++) {
      const at = NG_RECORD + 0x270 + i * 6;
      expect(hatRecord(b, i)).toMatchObject({ at, size: 6 });
      b.set([0x82, 0, 0x6c, 0xa8, 0xc5, 0x5a], at);
      const { axes, main } = povSettings(b, i);
      expect(povOutput(b, i)).toBe(3);
      expect(field(main, 'Function key').read(b)).toBe(6);
      checkValues(b, axes);
      checkValues(b, main);
      for (let v = 1; v <= 32; v++) {
        const h = 33 - v;
        field(axes, 'Vertical axis').write(b, v);
        field(axes, 'Horizontal axis').write(b, h);
        expect(b[at + 1] | (b[at + 2] << 8)).toBe(0x6c00 | (h - 1) << 5 | (v - 1));
        expect(field(axes, 'Vertical axis').read(b)).toBe(v);
        expect(field(axes, 'Horizontal axis').read(b)).toBe(h);
      }
      expect(() => field(axes, 'Horizontal axis').write(b, 33)).toThrow();
      expect(() => field(axes, 'Vertical axis').write(b, 0)).toThrow();
      for (let n = 0; n <= 6; n++) {
        field(main, 'Hat output').write(b, n);
        expect(povOutput(b, i)).toBe(n);
        expect(b[at + 3] & 0xfd).toBe(0xa8);
        expect(b[at + 5]).toBe(0x5a);
      }
      expect(povWarnings(b, i)).toContain('Enable the virtual keyboard under USB & keys.');
      field(main, 'POV type').write(b, 5);
      expect(povOutput(b, i)).toBe(0);
      expect(b[at] & 128).toBe(0);
      expect(b[at + 5]).toBe(0x5a);
    }
    expect(() => hatRecord(b, 4)).toThrow();
    expect(b[NG_RECORD + 0x288]).toBe(0);
    expect(b.subarray(0x20, NG_RECORD).some(Boolean)).toBe(false);
  });

  it('keeps both inversion flags and the spare function-key bit independent on both layouts', () => {
    for (const b of [demoBlock(), sample()]) {
      const { at, flags, target, ng } = hatRecord(b, 0);
      b[at] = 0x82;
      b[target] = 0xe3;
      const { main, axes } = povSettings(b, 0);
      field(axes, 'Invert vertical').write(b, 1);
      expect(b[at]).toBe(0x8a);
      field(axes, 'Invert horizontal').write(b, 1);
      expect(b[at]).toBe(0x9a);
      field(axes, 'Invert vertical').write(b, 0);
      expect(b[at]).toBe(0x92);
      field(main, 'Hat output').write(b, 3);
      const fn = field(povSettings(b, 0).main, 'Function key');
      expect(fn.read(b)).toBe(4);
      fn.write(b, 24);
      expect(b[target]).toBe(0xf7);
      field(main, 'POV activation').write(b, 1);
      expect(b[flags] & (ng ? 8 : 128)).toBe(ng ? 8 : 128);
    }
  });
});
