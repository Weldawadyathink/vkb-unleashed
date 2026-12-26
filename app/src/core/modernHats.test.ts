import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { XT_SIZE, withFixedCrc } from './block';
import { hatOverlaps, hatRecord, povButtonRange, povOutput, povSettings, povWarnings } from './device';
import { demoBlock } from './mock';
import { assignOutput, fieldsForOutput } from './outputs';
import { referencedLines } from './physical';
import { planRebuild } from './rebuild';
import { checkValues, field } from './testFields';

function sample(version: number, ng = false) {
  const b = ng ? ngExample() : demoBlock();
  b.set([version, version >> 8], ng ? 6 : 8);
  b[0x1e] = 1;
  return b;
}

describe('physical hat outputs and mouse source', () => {
  it('uses wire value seven for physical lines and preserves virtual and logical codes', () => {
    for (const index of [0, 1, 2, 3]) {
      const b = sample(0x2213), { at } = hatRecord(b, index);
      b.set([0x82, 0x2c, 0xc6, 0xf7], at);
      const output = field(povSettings(b, index).main, 'Hat output');
      expect(output.choices?.[7]).toBe('Buttons P');
      checkValues(b, [output]);
      output.write(b, 7);
      expect(b.slice(at, at + 4)).toEqual(Uint8Array.of(0x82, 0xec, 0xe6, 0xf7));
      const main = povSettings(b, index).main;
      field(main, 'First button').write(b, 125);
      expect(b[at + 3]).toBe(0xfc);
      expect(povButtonRange(b, index)).toEqual({ first: 125, count: 4, ambiguous: false });
      expect(povWarnings(b, index)).toEqual([]);
      const reserved = referencedLines(b);
      for (let i = 125; i <= 128; i++) expect(reserved.has(i)).toBe(true);
      field(main, 'Diagonal buttons').write(b, 0);
      expect(povButtonRange(b, index)?.count).toBe(8);
      expect(povWarnings(b, index)).toContain('The button range extends past line 128.');
      field(main, 'POV type').write(b, 1);
      expect(povButtonRange(b, index)?.count).toBe(4);
      for (const mode of [1, 2]) {
        output.write(b, mode);
        expect(povOutput(b, index)).toBe(mode);
        expect(b[at + 2] & 32).toBe(0);
      }
    }
  });

  it('keeps earlier, shorter and V20 files out of the new physical-line mode', () => {
    for (const b of [sample(0x2212), sample(0x2229, true), sample(0x2229).slice(0, XT_SIZE)]) {
      const { at } = hatRecord(b, 0);
      b[at] = 2;
      const before = b.slice();
      expect(() => field(povSettings(b, 0).main, 'Hat output').write(b, 7)).toThrow();
      expect(b).toEqual(before);
    }
  });

  it('shares just the high bit of the target with Numpad center position in both layouts', () => {
    for (const ng of [false, true]) for (const mode of [4, 5]) {
      const b = sample(0x2224, ng), { at, target } = hatRecord(b, 3);
      b[at] = 2; b[target] = 0x69;
      const main = () => povSettings(b, 3).main;
      field(main(), 'Hat output').write(b, mode);
      expect(main().some(f => f.label === 'Mouse source')).toBe(false);
      b[ng ? 6 : 8]++;
      const before = b.slice();
      field(main(), 'Mouse source').write(b, 1);
      before[target] = 0xe9;
      expect(b).toEqual(before);
      field(main(), 'Hat output').write(b, 3);
      expect(field(main(), 'Center position').read(b)).toBe(1);
      expect(main().some(f => f.label === 'Mouse source')).toBe(false);
      field(main(), 'Center position').write(b, 0);
      field(main(), 'Hat output').write(b, mode);
      expect(field(main(), 'Mouse source').read(b)).toBe(0);
      expect(b[target]).toBe(0x69);
    }
  });

  it('preserves stale discrete settings when opening, clears only the mode when switching to discrete', () => {
    const b = sample(0x2229);
    b.set([0x80, 0xec, 0xe6, 42], 0x34);
    const before = b.slice();
    expect(povOutput(b, 0)).toBe(0);
    expect(povSettings(b, 0).main.some(f => f.label === 'Hat output')).toBe(false);
    expect(b).toEqual(before);
    const type = field(povSettings(b, 0).main, 'POV type');
    type.write(b, 2);
    expect(povOutput(b, 0)).toBe(0);
    field(povSettings(b, 0).main, 'Hat output').write(b, 7);
    type.write(b, 0);
    expect(Array.from(b.slice(0x34, 0x38))).toEqual([0x80, 0x2c, 0xc6, 42]);
  });

  it('warns once for a shared interval and separates physical, virtual and logical targets', () => {
    const b = sample(0x2225);
    for (let i = 0; i < 4; i++) {
      const { at } = hatRecord(b, i);
      b[at] = 2;
      field(povSettings(b, i).main, 'Hat output').write(b, [7, 7, 2, 1][i]);
      field(povSettings(b, i).main, 'First button').write(b, [113, 116, 113, 113][i]);
      field(povSettings(b, i).main, 'Diagonal buttons').write(b, 1);
    }
    expect(hatOverlaps(b)).toEqual(['Hats 1 and 2 share physical line 116.']);
    expect(hatOverlaps(b, 3)).toEqual([]);
    field(povSettings(b, 0).main, 'First button').write(b, 115);
    expect(hatOverlaps(b, 1)).toEqual(['Hats 1 and 2 share physical lines 116–118.']);
    field(povSettings(b, 0).main, 'First button').write(b, 112);
    expect(hatOverlaps(b)).toEqual([]);
  });

  it.each([[0x2213, 7], [0x2225, 5]])('skips a logical hat route if output meaning changes at %i', (version, mode) => {
    const source = sample(version), current = sample(version - 1);
    field(povSettings(source, 0).main, 'Hat output').write(source, mode);
    current.set(source.slice(0x34, 0x38), 0x34);
    assignOutput(source, 15, 'hat');
    fieldsForOutput(source, 15)[0].write(source, 1);
    const plan = planRebuild(withFixedCrc(current), withFixedCrc(source));
    expect(JSON.stringify(plan.skipped)).toContain('Hat behavior differs');
  });
});
