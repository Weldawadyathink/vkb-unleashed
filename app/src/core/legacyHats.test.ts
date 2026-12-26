import { describe, expect, it } from 'vitest';
import { CLASSIC_SIZE, withFixedCrc, XT_SIZE } from './block';
import { povBase, povButtonRange, povFormat, povOutput, povSettings, povType, povWarnings } from './device';
import { demoBlock } from './mock';
import { assignOutput, fieldsForOutput } from './outputs';
import { referencedLines } from './physical';
import { planRebuild } from './rebuild';
import { checkValues, field } from './testFields';

function profile(version: number, size: number = CLASSIC_SIZE) {
  const b = demoBlock().slice(0, size);
  b.set([version & 255, version >> 8], 8);
  return b;
}

describe('hat output layouts', () => {
  it.each([0x1808, 0x1816, 0x1817, 0x1820])('leaves the pre-editor record area unused at %i', version => {
    const b = profile(version);
    b.set([0x20, 0, 0x73, 0x78, 0x37, 0x37, 0x37, 0x37], 0x34);
    for (const i of [0, 1]) {
      expect(povSettings(b, i)).toEqual({ main: [], axes: [] });
      expect(povOutput(b, i)).toBe(0);
      expect(povButtonRange(b, i)).toBeUndefined();
      expect(povWarnings(b, i)).toEqual([]);
    }
  });

  it.each([0x1852, 0x185f])('edits the original cross-byte axis field at %i without changing its neighbors', version => {
    const b = profile(version);
    b.set([128, 4, 0, 1, 128, 4, 0, 1], 0x34);
    const before = b.slice();
    for (const list of Object.values(povSettings(b, 0))) checkValues(b.slice(), list);
    expect(povType(b, 0)).toBe(0);
    const axes = (label: string, n: number) => field(povSettings(b, 0).axes, label).write(b, n);
    axes('Two axes', 1);
    axes('Second axis', 5);
    axes('First axis', 6);
    axes('Dead zone (%)', 27);
    axes('Curve type', 2);
    field(povSettings(b, 0).main, 'POV type').write(b, 3);
    expect(field(povSettings(b, 0).main, 'First button').read(b)).toBe(1);
    field(povSettings(b, 0).main, 'First button').write(b, 125);
    before.set([0x38, 0x57, 27, 125], 0x34);
    expect(b).toEqual(before);
    expect(povButtonRange(b, 0)).toEqual({ first: 125, count: 4, ambiguous: false });
    expect(povWarnings(b, 0)).toEqual([]);
    expect([125, 126, 127, 128].every(line => referencedLines(b).has(line))).toBe(true);
  });

  it.each([0x1860, 0x1870, 0x1880])('preserves early hat flags on a %i Classic profile', version => {
    const b = profile(version);
    b.set([0x20, 0, 0x73, 0x78, 0x37, 0x37, 0x37, 0x37], povBase(0));
    for (const i of [0, 1]) {
      expect(povOutput(b, i)).toBe(0);
      expect(povWarnings(b, i)).toEqual([]);
    }
    const fmt = povFormat(b);
    expect(fmt.types[2]).toBe('High resolution');
    const before = b.slice();
    const output = field(povSettings(b, 0).main, 'Hat output');
    expect(output.choices).toHaveLength(4);
    expect(() => output.write(b, 4)).toThrow();
    expect(b).toEqual(before);
    output.write(b, 2);
    expect(povOutput(b, 0)).toBe(2);
    before[povBase(0) + 1] = 0x80;
    expect(b).toEqual(before);
    expect(field(povSettings(b, 0).axes, 'Dead zone (%)').read(b)).toBe(15);
    expect(povButtonRange(b, 0)).toEqual(version < 0x1880
      ? { first: 120, count: 5, ambiguous: true } : { first: 121, count: 4, ambiguous: false });
    const lines = referencedLines(b);
    for (let i = version < 0x1880 ? 120 : 121; i <= 124; i++) expect(lines.has(i)).toBe(true);
    const type = field(povSettings(b, 0).main, 'POV type');
    b[povBase(0)] |= 0x80;
    type.write(b, 2);
    expect(b.slice(0x34, 0x38)).toEqual(new Uint8Array([0xa2, 0, 0x73, 0x78]));
    expect(povSettings(b, 0).main.find(f => f.label === 'Hat output')).toBeUndefined();
  });
  it.each([CLASSIC_SIZE, XT_SIZE])('supports both low-resolution choices on %i-byte 1.98 files', size => {
    const b = profile(0x1986, size), at = povBase(size === XT_SIZE ? 3 : 1), i = size === XT_SIZE ? 3 : 1;
    b.set([0x82, 0x8a, 0x23, 0x7f], at);
    expect(povFormat(b).types[2]).toBe('8-way hat');
    expect(povFormat(b).types[3]).toBe('High resolution');
    expect(povOutput(b, i)).toBe(2);
    expect(povWarnings(b, i)).toEqual(['The button range extends past line 128.']);
    field(povSettings(b, i).main, 'POV type').write(b, 3);
    expect(Array.from(b.slice(at, at + 4))).toEqual([3, 10, 0x23, 0x7f]);
  });
  it('leaves the split output on modern Classic files and preserves already-selected mode and type', () => {
    const b = profile(0x2050);
    b.set([0x82, 0x0a, 0x23, 0x7f], 0x34);
    expect(povOutput(b, 0)).toBe(4);
    expect(povFormat(b).types[3]).toBe('6-way shifter');
    field(povSettings(b, 0).main, 'POV type').write(b, 4);
    expect(Array.from(b.slice(0x34, 0x38))).toEqual([4, 10, 3, 0x7f]);
    for (const record of [[0x84, 0x40, 0x23, 0x7f], [0x82, 0xc0, 0, 0x7f]]) {
      b.set(record, 0x34);
      for (const f of povSettings(b, 0).main) if (f.label === 'POV type' || f.label === 'Hat output') f.write(b, f.read(b));
      expect(Array.from(b.slice(0x34, 0x38))).toEqual(record);
    }
  });
  it('rejects a hat assignment when identical record bytes have different meanings', () => {
    const source = profile(0x1852);
    source[0x1e] = 1;
    source.set([2, 0, 0, 127], 0x34);
    const current = source.slice();
    current.set([0x86, 0x19], 8);
    assignOutput(source, 15, 'hat');
    fieldsForOutput(source, 15)[0].write(source, 1);
    const plan = planRebuild(withFixedCrc(current), withFixedCrc(source));
    expect(JSON.stringify(plan.skipped)).toContain('Hat behavior differs');
  });
});
