import { describe, expect, it } from 'vitest';
import { composeShortcuts, countSteps, emptyRange, impact, macroUsage, roundPause } from './macroBuilder';
import { affectedRows, assignStep, emptyBank, macroOptions, macroProblems, sequence, setOptions, stepAt } from './macros';
import { demoBlock } from './mock';
import { assignOutput, heldModifiers } from './outputs';
import { logicalEntry } from './schema';

const key = { usage: 4, modifiers: 0, pause: 0 };
const sample = [{ ...key, modifiers: 255, pause: 1250 }, { ...key, usage: 40, pause: 3400 }, { ...key, usage: 115 }];

describe('macro sequence builder', () => {
  it('uses current modifier flags to drop stale keys and preserve known sides', () => {
    const flags = { ctrlKey: true, altKey: false, shiftKey: true, metaKey: false };
    expect(heldModifiers(0, flags)).toBe(3);
    expect(heldModifiers(255, flags)).toBe(0x33);
    expect(heldModifiers(0x94, flags)).toBe(0x12);
    expect(heldModifiers(3, { ...flags, ctrlKey: false, shiftKey: false, metaKey: true })).toBe(8);
  });

  it('packs four steps per row, changes only the intended rows and preserves adjacent option nibbles', () => {
    const bank = emptyBank();
    setOptions(bank, 0, 5, false);
    setOptions(bank, 3, 6, true);
    bank[0x3fb] = 123;
    bank[0x3fc] = 165;
    const before = bank.slice(), result = composeShortcuts(bank, undefined, 1, 7, sample);
    expect(countSteps(sample)).toBe(5);
    expect(result).toMatchObject({ steps: 5, count: 2, duration: 5250 });
    const after = result.block;
    expect(bank).toEqual(before);
    expect([...after.slice(8, 18)]).toEqual([3, 254, 124, 125, 39, 255, 124, 162, 114, 255]);
    expect(after.slice(18, 24).every(n => n === 255)).toBe(true);
    expect(affectedRows(bank, after)).toEqual([1, 2]);
    expect(macroOptions(after, 1)).toEqual({ set: 7, next: true });
    expect(macroOptions(after, 2)).toEqual({ set: 7, next: false });
    expect(after.slice(0x3fb)).toEqual(bank.slice(0x3fb));
    const view = sequence(after, 1);
    expect(view.time).toBe(result.duration);
    expect(view.actions.map(a => a.time)).toEqual([0, 200, 1450, 1650, 5050]);
    expect(macroProblems(after).errors).toEqual([]);
  });

  it('rounds to supported pauses and rejects values the builder cannot encode', () => {
    expect([0, 4, 5, 10, 1249, 1251, 1274, 1275, 1499, 12500, 80000].map(roundPause))
      .toEqual([0, 0, 10, 10, 1250, 1250, 1250, 1300, 1500, 12500, 12500]);
    for (const pause of [-1, 1, 1270, Infinity, NaN, 12501])
      expect(() => composeShortcuts(emptyBank(), undefined, 0, 0, [{ ...key, pause }])).toThrow();
    for (const pause of [10, 1250, 1300, 12500])
      expect(sequence(composeShortcuts(emptyBank(), undefined, 0, 0, [{ ...key, pause }]).block, 0).time).toBe(pause + 200);
  });

  it('honors the firmware limit, shortcut settings, available space and timing validity', () => {
    const bank = emptyBank(), profile = demoBlock();
    profile[0x10] &= 127;
    expect(() => composeShortcuts(bank, profile, 0, 0, sample)).toThrow('extended');
    expect(() => composeShortcuts(bank, undefined, 117, 0, sample)).toThrow('118');
    expect(() => composeShortcuts(bank, undefined, 0, 0, [])).toThrow('at least one');
    profile.set([0x90, 0x19], 8);
    expect(macroUsage(bank, profile)).toHaveLength(32);
    expect(() => composeShortcuts(bank, profile, 31, 1, [key, key, key, key, key])).toThrow('32');
    const full = composeShortcuts(bank, undefined, 0, 0, Array(472).fill(key));
    expect(sequence(full.block, 0).actions).toHaveLength(472);
    expect(emptyRange(macroUsage(full.block), 1)).toBe(-1);
    bank[0x3b0] = 128;
    expect(() => composeShortcuts(bank, undefined, 0, 0, [key])).toThrow('timing');
  });

  it('avoids blank rows already targeted by a call, a continuation or a logical assignment', () => {
    const b = emptyBank(), p = demoBlock();
    setOptions(b, 0, 0, true);
    assignStep(b, 2, 0, 'macro');
    b[stepAt(2, 0) + 1] = 4;
    assignOutput(p, 3, 'macro');
    p[logicalEntry(3) + 1] = 128 + 5;
    const used = macroUsage(b, p);
    expect(emptyRange(used, 1)).toBe(3);
    expect(emptyRange(used, 2)).toBe(6);
    expect(impact(used, 1, 1)).toEqual(['Macro 2 · called by macro 1']);
    expect(impact(used, 4, 2)).toEqual(['Macro 5 · called by macro 3', 'Macro 6 · assigned to line 4']);
    expect(impact(used, 0, 2)).toEqual(['Macro 1 · replaces existing steps or options']);
    expect(impact(used, 6, 2)).toEqual([]);
  });
});
