import { describe, expect, it } from 'vitest';
import { profileSizes, withFixedCrc } from './block';
import { rowSends } from './chart';
import { encoderFields, encoderModifier, encoderMultipliers, encoderRoute } from './encoder';
import { multiplierUses, setMultiplierTable } from './encoderTable';
import { demoBlock, MockStick } from './mock';
import { assignPhysical, extensionEntry, physicalSettings, referencedLines } from './physical';
import { profileDifferences } from './profileDifferences';
import { copyRecords, multiplierDifferences, pasteRecords } from './recordClipboard';
import { reviewIssues } from './review';
import { physicalEntry } from './schema';
import { changedSections, composeSections } from './sections';
import { field } from './testFields';

const set = (b: Uint8Array, label: string, value: number, i = 0) => field(physicalSettings(b, i), label).write(b, value);

describe('encoder modes and secondary outputs', () => {
  it.each(profileSizes)('keeps disabled routes tied to normal edits for %i bytes', size => {
    const b = demoBlock().slice(0, size);
    const at = physicalEntry(0);
    set(b, 'Normal first output', 45);
    expect([...b.slice(at, at + 4)]).toEqual([99, 44, 44, 44]);
    set(b, 'Modifier 2', 1);
    set(b, 'Modifier 2 first output', 71);
    set(b, 'Normal first output', 127);
    expect([...b.slice(at, at + 4)]).toEqual([99, 126, 126, 70]);
    expect(encoderModifier(b, 0, 1)).toBe(0);
    expect(rowSends(b, 1, 1).via).toBe(127);
    expect(rowSends(b, 2, 2).via).toBe(72);
    set(b, 'Modifier 1', 1);
    expect(encoderRoute(b, 0, 1).action).toBe(0);
    set(b, 'Modifier 1', 0);
    set(b, 'Normal action', 1);
    set(b, 'Normal axis', 5);
    set(b, 'Normal multiplier', 4);
    expect([...b.slice(at + 1, at + 4)]).toEqual([163, 163, 70]);
    set(b, 'Modifier 2', 0);
    expect(b[at + 3]).toBe(163);
    expect(rowSends(b, 1, 2).text).toBe('Trim axis 5 · ×16');
  });

  it('selects Shift with zero and keeps modal destinations out of Shift reports', () => {
    const b = demoBlock();
    b.set([0x61, 99, 100, 110], 0x10c);
    b[0x800] = 0;
    expect(encoderModifier(b, 0, 1)).toBe(1);
    expect(rowSends(b, 2, 1).via).toBe(102);
    set(b, 'Modifier 1', 2); set(b, 'Modifier 2', 3);
    expect(b[0x800]).toBe(9);
    expect(rowSends(b, 2, 1).via).toBe(101);
    expect(rowSends(b, 2, 2).via).toBe(101);
    expect(referencedLines(b).has(112)).toBe(true);
    set(b, 'Modifier 2', 0);
    expect(b[0x800]).toBe(1);
    expect(b[0x10f]).toBe(99);
    expect(referencedLines(b).has(112)).toBe(false);
    set(b, 'Modifier 1', 1);
    expect(b[0x800]).toBe(0);
    expect(b[0x10e]).toBe(100);
    set(b, 'Normal first output', 101);
    expect(encoderModifier(b, 0, 1)).toBe(0);
    expect(() => encoderModifier(b, 0, 3)).toThrow();
    expect(() => encoderFields(b, 127)).toThrow();
  });

  it('clears only the dormant route’s Scroll bit when creating a new button pair', () => {
    const b = demoBlock();
    b[0x800] = 0xe0;
    set(b, 'Modifier 1', 1);
    expect(encoderRoute(b, 0, 1)).toMatchObject({ active: true, action: 0, value: 3 });
    expect(b[0x800]).toBe(0xc0);
    set(b, 'Modifier 2', 1);
    expect(b[0x800]).toBe(0x80);
    const previous = demoBlock();
    previous.set([0x79, 0x21], 8);
    previous[0x800] = 0xe0;
    set(previous, 'Modifier 2', 1);
    expect(previous[0x800]).toBe(0xe0);
  });

  it('dates Scroll, pulse duration and pulse mode independently', () => {
    const b = demoBlock();
    const labels = () => encoderFields(b, 0).map(f => f.label);
    b.set([0x79, 0x21], 8);
    expect(() => set(b, 'Normal action', 2)).toThrow();
    b[8] = 0x7a;
    set(b, 'Normal action', 2);
    set(b, 'Scroll direction', 1);
    set(b, 'Normal multiplier', 5);
    expect(b[extensionEntry(0)]).toBe(16);
    expect([...b.slice(0x10d, 0x110)]).toEqual([168, 168, 168]);
    expect(rowSends(b, 1, 1)).toMatchObject({ text: 'Scroll − · ×32', scroll: true });
    expect(rowSends(b, 1).trimAxis).toBeUndefined();
    const mock = new MockStick({ block: b });
    mock.held.add(1);
    const reports = new Map<number, Uint8Array>();
    mock.onInput((id, bytes) => reports.set(id, bytes))();
    expect(reports.get(12)?.some(Boolean)).toBe(false);
    expect(labels()).not.toContain('Pulse length (ms)');
    b[8] = 0x7e;
    expect(labels()).toContain('Pulse length (ms)');
    expect(labels()).not.toContain('Pulse mode');
    b[8] = 0x7f;
    set(b, 'Pulse mode', 2); set(b, 'Pulse length (ms)', 150);
    expect(b[0x801]).toBe(47);
    set(b, 'Normal action', 0);
    expect(b[0x800]).toBe(0);
    expect(b[0x10d]).toBe(0);
  });
});

describe('shared encoder table', () => {
  it('edits eight low 12-bit values and rejects overflow or clearing an existing slot atomically', () => {
    const b = demoBlock();
    b.fill(0xab, 0x5f0, 0x600);
    const old = withFixedCrc(b);
    b.set(old);
    const factors = [1, 2, 123, 223, 512, 1024, 2048, 4095];
    expect(() => setMultiplierTable(b, old, [...factors.slice(0, 7), 4096])).toThrow();
    expect(() => setMultiplierTable(b, old, [...factors.slice(0, 7), 0])).toThrow();
    expect(() => setMultiplierTable(b, old, [])).toThrow();
    expect(() => setMultiplierTable(b.slice(0, 2048), old, factors)).toThrow();
    expect(b).toEqual(old);
    setMultiplierTable(b, old, factors);
    expect(encoderMultipliers.map(f => f.read(b))).toEqual(factors);
    expect([...b.slice(0x5fc, 0x600)]).toEqual([0, 168, 255, 175]);
    expect(b.slice(0, 0x5f0)).toEqual(old.slice(0, 0x5f0));
    expect(b.slice(0x600)).toEqual(old.slice(0x600));
    expect(changedSections(old, b)[7]).toBe(16);
    expect(composeSections(old, b, 8).slice(10)).toEqual(old.slice(10));
    expect(profileDifferences(old, b)).toHaveLength(8);
    expect(profileDifferences(old, b)[7]).toMatchObject({ area: 'Encoder table', label: 'Multiplier 8', to: '4095' });
  });

  it('shows shared consumers, warns on unset values and never imports a different table with a button pair', () => {
    const b = demoBlock(), original = b.slice();
    assignPhysical(b, 126, 'encoder', true);
    for (const line of [0, 126]) {
      set(b, 'Use multiplier table', 1, line);
      set(b, 'Normal action', 1, line);
      set(b, 'Normal axis', 16, line);
      set(b, 'Normal multiplier slot', 8, line);
    }
    set(b, 'Modifier 1', 1);
    set(b, 'Modifier 1 action', 1);
    set(b, 'Modifier 1 axis', 12);
    set(b, 'Modifier 1 multiplier slot', 8);
    expect(multiplierUses(b)[7]).toEqual(['Line 1 · normal', 'Line 1 · modifier 1', 'Line 127 · normal']);
    expect(reviewIssues(original, b).join()).toContain('Encoder multiplier 8 is unset');
    encoderMultipliers[7].write(b, 1250);
    expect(rowSends(b, 128).text).toBe('Trim axis 16 · slot 8 · ×1250');
    expect(rowSends(b, 1, 1).text).toBe('Trim axis 12 · slot 8 · ×1250');
    expect(reviewIssues(original, b).join()).not.toContain('is unset');
    const copy = copyRecords(b, 'buttons', 0, 1);
    expect(copy.multipliers).toEqual([{ index: 7, value: 1250 }]);
    expect(copyRecords(b, 'buttons', 0, 1, 'logical').multipliers).toEqual([]);
    const result = pasteRecords(original, copy, 126);
    expect(multiplierDifferences(result, copy).join()).toContain('1250');
    expect(multiplierDifferences(b, copy)).toEqual([]);
    expect(encoderMultipliers[7].read(result)).toBe(0);
  });
});
