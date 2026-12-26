import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { moduleBase, moduleSettings, moduleSize, moduleSlot, moduleSummary, moduleWarnings, portWarnings,
  registerMask, registerMaskAt, serialSettings, swapModules } from './modules';
import { flag } from './settings';
import { checkValues, field } from './testFields';
import { ngRestorePlan, ngWritePlan } from './v20Areas';
import { ngNamedChanges } from './v20Differences';
import { ngReviewIssues } from './v20Review';

describe('V20 external modules', () => {
  it('reads all eight common headers and writes the last input in contiguous axis order', () => {
    const b = ngExample(), at = 78 + 7 * 24;
    b[at + 7] = 0xf8;
    b[at + 16] = 0xb8; b[at + 17] = 0xaa; b[at + 19] = 0xbb;
    const old = b.slice();
    expect(moduleBase(0, b)).toBe(78);
    expect(moduleBase(7, b)).toBe(at);
    expect(moduleSize(b)).toBe(24);
    expect(() => moduleBase(8, b)).toThrow();
    expect(() => moduleSlot(0, 8, b)).toThrow();
    expect(() => swapModules(b, 0, 7)).toThrow(/V20/);
    const fields = Object.values(moduleSettings(7, b)).flat();
    checkValues(b, fields);
    const set = (label: string, value: number) => field(fields, label).write(b, value);
    set('Device type', 13); set('Port', 2); set('Polling interval', 3);
    set('Address low', 123); set('Address high', 200); set('Alternate configuration', 3);
    set('Register count', 16); set('First register', 16); set('Axis count', 8);
    set('Register bindings', 1); set('Encoder count', 9);
    set('First LED', 63); set('LED count', 63);
    expect([...b.slice(at, at + 8)]).toEqual([123, 200, 109, 11, 0, 231, 255, 255]);
    expect(moduleSummary(b, 7)).toMatchObject({ name: 'SEM', first: 16, count: 16, start: 121, end: 248,
      axes: 8, bus: 'USART3', address: '200.123', leds: 63, firstLed: 63 });
    const slot = moduleSlot(7, 7, b);
    checkValues(b, slot);
    slot[0].write(b, 2);
    slot[2].write(b, 1);
    for (let n = 1; n <= 32; n++) {
      slot[1].write(b, n);
      expect(b[at + 15]).toBe((n - 1) * 8 + 2);
      expect(slot[1].read(b)).toBe(n);
    }
    expect(() => slot[1].write(b, 33)).toThrow();
    expect([...b.slice(at + 15, at + 20)]).toEqual([250, 184, 170, 128, 187]);
    expect(b.slice(0, at)).toEqual(old.slice(0, at));
    expect(b.slice(at + 19)).toEqual(old.slice(at + 19));
    expect(ngWritePlan(old, b)).toEqual({ global: 9, profile: 0 });
    expect(ngNamedChanges(old, b)).toContainEqual(expect.objectContaining({ area: 'Module 8', label: 'Slot 8 axis', to: '32' }));
    expect(ngReviewIssues(old, b).join()).toMatch(/Module 8 extends past line 128/);
    b[at + 7] &= 7; b[at + 16] ^= 255; b[at + 17] ^= 255; b[at + 20] ^= 255;
    expect(() => ngWritePlan(old, b)).toThrow(/protected/);
    const restored = ngRestorePlan(old, b, ['External modules']);
    expect(restored.preserved).toBe(4);
    expect([...restored.next.slice(at + 15, at + 21)]).toEqual([250, 184, 170, 128, 187, 0]);
    expect(restored.next[at + 7]).toBe(255);
  });

  it('separates USART, address, mask and encoder fields and reports problems on the right port', () => {
    const b = ngExample();
    b[0x20] = 1; b[0x21] = 2; b[0x24] = 7;
    const old = b.slice();
    for (let i = 0; i < 3; i++) {
      const [mode, type, speed] = serialSettings(i, b);
      mode.write(b, 1); type.write(b, 2); speed.write(b, 5);
      expect(b[0x46 + i]).toBe(177);
    }
    flag('Register 16', registerMaskAt(b), 15).write(b, 1);
    expect(registerMask(b)).toBe(0x8000);
    expect([...b.slice(0x20, 0x26)]).toEqual([1, 2, 0, 0, 7, 0]);
    expect(ngWritePlan(old, b)).toEqual({ global: 4, profile: 0 });
    expect(ngNamedChanges(old, b).some(row => row.label === 'USART3 mode')).toBe(true);
    b[0x12] = 2; b[0x11] = 2;
    expect(portWarnings(b)).toHaveLength(2);
    b[0x46] = 0; b[0x48] = 0;
    expect(portWarnings(b)).toEqual([]);
    b[80] = 13; b[81] = 8;
    expect(moduleWarnings(b)).toContain('Module 1 uses USART3, which is off.');
    expect(moduleWarnings(old)).toEqual([]);
  });
});
