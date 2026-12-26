import { describe, expect, it } from 'vitest';
import { CLASSIC_SIZE, withFixedCrc, XT_SIZE } from './block';
import { importSettings } from './draft';
import { moveEvent } from './lighting';
import {
  clearLogic, hasPulse, logicBase, logicExtension, logicFields, logicGroup, logicOutputCount, logicSignals, logicTarget,
  pulseDuration, setLogicType,
} from './logic';
import { demoBlock } from './mock';
import { referencedLines } from './physical';
import { profileDifferences } from './profileDifferences';
import { getBits } from './schema';
import { checkValues, field } from './testFields';

function rule(op: number, version = 0x220c) {
  const b = demoBlock(), at = logicBase(29), ext = logicExtension(29);
  b[8] = version & 255; b[9] = version >> 8;
  setLogicType(b, 29, op);
  const fields = () => Object.values(logicFields(b, 29)).flat();
  return { b, at, ext, fields, edit: (label: string, n: number) => field(fields(), label).write(b, n) };
}

describe('Boolean element pin assignments', () => {
  it('uses only the middle pin for a jumper, including the third layer, inversion and edge bits', () => {
    const { b, at, edit } = rule(1);
    b[at] = 94; b[at + 1] = 95;
    edit('Input 1 number', 110); edit('Invert input 1', 1); edit('Edge trigger 1', 1);
    expect([...b.slice(at, at + 8)]).toEqual([94, 95, 109, 255, 0, 0x50, 0, 4]);
    const lines = referencedLines(b);
    expect([95, 96, 110].map(n => lines.has(n))).toEqual([false, false, true]);
    edit('Input 1 layer', 7); edit('Input 1 number', 5);
    expect(b[at + 4]).toBe(0xc0); expect(b[at + 5]).toBe(0x51);
    moveEvent(b, 4, 0);
    expect(b[at + 2]).toBe(0); expect(b[at]).toBe(94);
  });

  it('keeps reset, data and clock distinct for D and JK triggers', () => {
    const { b, at, edit } = rule(12);
    edit('Data number', 99); edit('Reset number', 110); edit('Clock layer', 6); edit('Clock number', 20);
    expect([...b.slice(at, at + 3)]).toEqual([98, 109, 19]);
    expect(logicSignals(b, 29)[2]).toMatchObject({ slot: 2, layer: 6, number: 20, name: 'Clock', edge: true });
    setLogicType(b, 29, 11);
    expect(logicSignals(b, 29).map(s => s.name)).toEqual(['J', 'K', 'Clock']);
  });

  it('stores both comparators without confusing thresholds or direction with button lines', () => {
    const { b, at, fields, edit } = rule(14);
    expect(fields().some(f => f.label.startsWith('Second'))).toBe(false);
    setLogicType(b, 29, 15);
    b[at] = 128;
    edit('Input axis', 16); edit('Hysteresis (%)', 3); edit('First threshold (%)', 91); edit('Second threshold (%)', 98);
    edit('Reverse first threshold', 1); edit('Reverse second threshold', 1);
    expect([...b.slice(at, at + 3)]).toEqual([239, 91, 98]);
    expect(b[at + 5] & 0x18).toBe(0x18);
    const used = referencedLines(b);
    expect(used.has(92) || used.has(99)).toBe(false);
    edit('Axis source', 1);
    expect(b[at + 4] & 3).toBe(1);
    expect(fields().some(f => f.label.startsWith('Reverse'))).toBe(false);
    checkValues(b, fields());
  });

  it('reserves exactly two directional pulses or the whole set of zone outputs', () => {
    const { b, at, edit } = rule(17);
    edit('Output layer', 1); edit('Output number', 112); edit('Number of zones', 15);
    expect(b[at + 1]).toBe(15);
    expect(getBits(b, at + 4, 6, 3)).toBe(2);
    expect(logicOutputCount(b, 29)).toBe(15);
    expect(referencedLines(b).has(126)).toBe(true);
    edit('Zone mode', 0);
    expect(logicOutputCount(b, 29)).toBe(2);
    expect(referencedLines(b).has(114)).toBe(false);
    expect(referencedLines(b).has(113)).toBe(true);
    expect(() => edit('Number of zones', 16)).toThrow();
  });

  it('rejects unavailable operations without changing a profile', () => {
    for (const [op, version] of [[14, 0x211f], [15, 0x211f], [16, 0x211f], [17, 0x2138]]) {
      const { b } = rule(2, version);
      const before = b.slice();
      expect(() => setLogicType(b, 29, op)).toThrow(/firmware/);
      expect(b).toEqual(before);
    }
    expect(() => setLogicType(demoBlock().slice(0, CLASSIC_SIZE), 0, 2)).toThrow(/Classic/);
  });

  it('separates modal switch ID from position count and never rewires cyclic or modifier layers as LEDs', () => {
    const { b, at, fields, edit } = rule(16);
    edit('Modal switch number', 4); edit('Position number', 118); edit('Positions', 8); edit('Neutral position', 1);
    expect(logicTarget(b, 29)).toBe('Modal switch 4');
    expect(b[at + 1]).toBe(7); expect(b[at + 6]).toBe(0x1c);
    expect(referencedLines(b).has(125)).toBe(true);
    expect(referencedLines(b).has(126)).toBe(false);
    edit('Position layer', 7); edit('Position number', 5);
    edit('Shift layer', 7); edit('Shift number', 6);
    expect(logicSignals(b, 29)).toMatchObject([{ layer: 8, width: 1, number: 5 }, { layer: 6, number: 6 }]);
    const saved = b.slice();
    moveEvent(b, 4, 5);
    expect(b.slice(at, at + 8)).toEqual(saved.slice(at, at + 8));
    expect(() => edit('Modal switch number', 5)).toThrow();
    checkValues(b, fields());
  });

  it('limits the modulus to 16, preserves neighboring bits and excludes auto reverse with split inputs', () => {
    const { b, edit, fields, at } = rule(13, 0x219c);
    edit('Counter outputs', 1); edit('Modulus', 16); edit('Output layer', 0); edit('Output number', 111);
    expect(b[at + 6]).toBe(0xf3);
    expect(referencedLines(b).has(126)).toBe(true);
    edit('Counter mode', 2); edit('Separate count inputs', 1);
    expect(getBits(b, at + 7, 3, 3)).toBe(3);
    expect(() => edit('Counter mode', 2)).toThrow();
    expect(logicSignals(b, 29).map(s => s.name)).toEqual(['Count down', 'Reset', 'Count up']);
    checkValues(b, fields());
    expect(rule(13, 0x219b).fields().some(f => f.label === 'Separate count inputs')).toBe(false);
  });

  it('uses amplitude and bias fields instead of digital inputs for a function generator', () => {
    const { b, edit, at } = rule(18);
    edit('Amplitude (%)', 88); edit('Bias (%)', 77); edit('Waveform', 4); edit('Enable layer', 6); edit('Enable number', 30);
    expect([...b.slice(at, at + 3)]).toEqual([87, 76, 29]);
    expect(logicSignals(b, 29)).toMatchObject([{ layer: 6, number: 30, slot: 2 }]);
    expect(referencedLines(b).has(88)).toBe(false);
  });
});

describe('Boolean extensions', () => {
  it('limits timing to supported firmware, seeds a usable duration and respects the multiplier', () => {
    const { b, edit, fields, ext } = rule(3, 0x2173);
    const xt = b.slice(0, XT_SIZE);
    expect(hasPulse(xt)).toBe(false);
    xt[ext] = 255;
    clearLogic(xt, 29);
    expect(xt[ext]).toBe(255);
    expect(hasPulse(b.slice(0, CLASSIC_SIZE))).toBe(false);
    expect(hasPulse(rule(3, 0x2172).b)).toBe(false);
    expect(fields().some(f => f.label === 'Timing mode')).toBe(false);
    b[ext + 1] = 0x60;
    edit('Enable timed output', 1);
    expect(pulseDuration(b, 29)).toBe(1);
    edit('Pulse time (ms)', 200); edit('Time multiplier', 3);
    expect(pulseDuration(b, 29)).toBe(200000);
    expect(b[ext + 1] & 0x60).toBe(0x60);
    edit('Enable timed output', 0); expect(pulseDuration(b, 29)).toBe(0);
    edit('Enable timed output', 1); expect(pulseDuration(b, 29)).toBe(200000);
    clearLogic(b, 29); expect(b[ext + 1]).toBe(0x60);
  });

  it('moves only known extension bits during a selective import, reset or clear', () => {
    const { b, edit, ext } = rule(3);
    b.set([5, 0, 230, 21], ext);
    const original = b.slice();
    edit('Color group', 8); edit('Timing mode', 1); edit('Pulse time (ms)', 202);
    expect(logicGroup(b, 29)).toBe(8);
    expect(profileDifferences(original, b)).toContainEqual({ area: 'Boolean 30', label: 'Color group', from: '1', to: '8' });
    expect(b[ext + 3]).toBe(245);
    const incoming = b.slice();
    incoming[ext] ^= 7; incoming[ext + 2] = 0; incoming[ext + 3] |= 31;
    const mixed = importSettings(withFixedCrc(original), withFixedCrc(incoming), ['buttons']);
    expect(mixed.slice(ext, ext + 4)).toEqual(b.slice(ext, ext + 4));
    clearLogic(b, 29);
    expect(b.slice(ext, ext + 4)).toEqual(original.slice(ext, ext + 4));
    clearLogic(b, 29, original);
    expect(b).toEqual(original);
  });
});
