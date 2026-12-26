import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { checkValues, field } from './testFields';
import { ngDifferences } from './v20';
import { buttonRecord, ngButtonFields, ngFunction, setNgFunction, type NgFunction, type NgTable } from './v20Buttons';

function action(key: NgFunction, table: NgTable = 'contact', line = 53) {
  const b = ngExample(), at = buttonRecord(table, line);
  b.set([0xfb, 255, 255], at);
  setNgFunction(b, table, line, key);
  const fields = () => ngButtonFields(b, table, line);
  return { b, at, fields, set: (label: string, n: number) => field(fields(), label).write(b, n),
    read: (label: string) => field(fields(), label).read(b), bytes: () => [...b.slice(at, at + 3)] };
}

describe('V20 switch and axis functions', () => {
  for (const table of ['contact', 'layer'] as const) {
    it('round-trips every action variant at the final ' + table + ' record', () => {
      for (const key of ['aux', 'fix', 'trim', 'mini', 'hat', 'tempo'] as const) {
        const { b, at, fields, set } = action(key, table, 127);
        const before = b.slice();
        const mode = fields().find(f => f.choices)!;
        for (const n of Object.keys(mode.choices!).map(Number)) {
          set(mode.label, n);
          expect(ngFunction(b, table, 127)).toBe(key);
          checkValues(b, fields());
          expect(ngDifferences(b, before).every(p => p >= at && p < at + 3)).toBe(true);
        }
      }
    });
  }

  it('packs three trim axes, a signed Auto rate and an absolute percentage independently', () => {
    const { set, bytes, b, at, read } = action('trim');
    b[at + 2] = 128;
    set('Trim axis 1', 31); set('Trim axis 2', 12); set('Trim axis 3', 25);
    expect(bytes()).toEqual([0x30, 0x9f, 0xe5]);
    set('Trimmer function', 3);
    expect(bytes()).toEqual([0x33, 0, 0]);
    set('Axis', 32); set('Sign', 1); set('Rate', 7); set('Step', 128);
    expect(bytes()).toEqual([0x33, 255, 255]);
    set('Trimmer function', 4);
    set('Axis', 17); set('Sign', 1); set('Value (%)', 100);
    expect(bytes()).toEqual([0x34, 0x90, 0x8c]);
    expect(read('Value (%)')).toBe(100);
    expect(() => set('Value (%)', 101)).toThrow();
  });

  it('distinguishes a switched-off target from axis one and clears the off modes when leaving Switch', () => {
    const { set, bytes, read } = action('aux', 'layer');
    set('AUX function', 2); set('Alternate action', 1);
    set('Source axis', 32); set('Axis count', 4); set('Target axis', 0);
    set('Source when off', 1); set('Target when off', 1);
    expect(bytes()).toEqual([2, 224, 255]);
    expect(read('Target axis')).toBe(0);
    set('Target axis', 1);
    expect(bytes()).toEqual([2, 224, 239]);
    set('AUX function', 4);
    expect(bytes()).toEqual([4, 224, 143]);
  });

  it('uses the two timer fields only for FA0 and switches to separate FA5 fields', () => {
    const { set, bytes, b, at } = action('fix');
    b[at + 2] = 0x83;
    set('Timer', 6); set('Timer mode', 1);
    expect(bytes()).toEqual([16, 0, 187]);
    set('Axis 1 index', 17); set('Axis 2 index', 26);
    expect(() => set('Axis 3 index', 1)).toThrow(/Missing field/);
    expect(bytes()).toEqual([16, 0x51, 187]);
    set('Fix axes mode', 3);
    expect(bytes()).toEqual([19, 0x51, 0x83]);
    set('Axis 3 index', 31);
    set('Fix axes mode', 0);
    expect(bytes()).toEqual([16, 0x51, 0x83]);
    set('Fix axes mode', 5);
    set('Group', 3); set('Alternate action', 1); set('Value (%)', 53); set('Axis', 29);
    expect(bytes()).toEqual([21, 124, 181]);
  });

  it('packs two modifier destinations separately from the three Tempo 3S selectors', () => {
    const { set, bytes, read } = action('tempo');
    set('Tempo type', 2); set('Action 1', 3); set('First modifier', 7);
    set('Also send first button', 1); set('Action 2', 2); set('Second modifier', 2);
    expect(bytes()).toEqual([0x52, 129, 0x6b]);
    set('Action 1', 2);
    expect(read('First modifier')).toBe(1);
    set('Tempo type', 4); set('Short press', 1); set('Long press', 2); set('Double press', 3);
    expect(bytes()).toEqual([0x54, 57, 0]);
    set('Tempo type', 0);
    expect(bytes()).toEqual([0x50, 54, 0]);
  });

  it('preserves the spare byte, initializes a SubShift listener and reverses the Tempo B reset bit', () => {
    const { set, bytes, b, at, read } = action('mini');
    b[at + 2] = 111;
    set('POV number', 4); set('Switch by', 1); set('Short press', 2); set('Start in POV mode', 1);
    expect(bytes()).toEqual([0x1e, 199, 111]);
    set('Switch by', 4);
    expect(read('SubShift number')).toBe(1);
    expect(() => set('SubShift number', 4)).toThrow();
    set('Switch by', 5); set('Reset axes on short press', 0);
    expect(bytes()).toEqual([0x1e, 183, 111]);
    set('Reset axes on short press', 1);
    expect(bytes()).toEqual([0x1e, 151, 111]);
    const hat = action('hat');
    hat.set('POV number', 2); hat.set('Switch by', 1); hat.set('Cyclic number', 4);
    expect(hat.bytes()).toEqual([0x3c, 101, 0]);
  });
});
