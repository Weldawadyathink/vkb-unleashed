import { describe, expect, it } from 'vitest';
import { gripControls, gripLines, gripWarnings } from './grip';
import { demoBlock } from './mock';
import { referencedLines } from './physical';
import { reviewIssues } from './review';
import { checkValues, field } from './testFields';
import { zoneSettings } from './axes';

describe('MCG virtual button positions', () => {
  it('preserves unrelated bits and the fixed line order in both records', () => {
    const b = demoBlock();
    b.set([0x1a, 0, 0xa1, 0xc7, 0x23, 0x34, 0, 0xfc], 0x31c);
    b.set([0, 0x80, 0x41, 0xa5], 0x328);
    const t = gripControls(b, 'trigger'), r = gripControls(b, 'brake');
    t.enable.write(b, 1); r.enable.write(b, 1);
    field(t.fields, 'First trigger line').write(b, 90);
    field(t.fields, 'Safe').write(b, 1);
    field(t.fields, 'Armed').write(b, 1);
    field(t.fields, 'Fire 2').write(b, 1);
    field(t.fields, 'Fire mode').write(b, 2);
    t.thresholds[0].write(b, 15); t.thresholds[1].write(b, 5);
    field(r.fields, 'First brake line').write(b, 126);
    field(r.fields, 'High limit').write(b, 1);
    r.thresholds[0].write(b, 6);
    expect([...b.slice(0x31c, 0x324)]).toEqual([0xfa, 179, 0xa1, 0xc7, 0x23, 0xb4, 0x6d, 0xfe]);
    expect([...b.slice(0x328, 0x32c)]).toEqual([251, 0xb4, 0x41, 0xa5]);
    expect(gripLines(b, 'trigger').filter(v => v.active).map(v => v.line)).toEqual([90, 92, 93]);
    expect(gripLines(b, 'brake').filter(v => v.active).map(v => v.line)).toEqual([126, 128]);
    const refs = referencedLines(b);
    expect(refs.has(93)).toBe(true);
    expect(refs.has(91)).toBe(false);
    expect(gripWarnings(b)).toEqual([]);
  });

  it('supports versioned axis settings and split brake axis codes', () => {
    const b = demoBlock();
    for (const word of [0x213f, 0x2140, 0x219e, 0x219f, 0x220c]) {
      b[8] = word; b[9] = word >> 8;
      for (const kind of ['trigger', 'brake'] as const) {
        const { enable, fields, thresholds, axis } = gripControls(b, kind);
        checkValues(b, [enable, ...fields, ...axis, ...thresholds]);
        expect(!!axis.length).toBe(word < 0x219f);
      }
    }
    b[8] = 0x40; b[9] = 0x21; b[0x329] = 0x3f; b[0x32a] = 0xff;
    field(gripControls(b, 'brake').axis, 'Brake axis').write(b, 15);
    expect(b[0x329]).toBe(0x7f);
    expect(b[0x32a]).toBe(0xe6);
    b[8] = 0x3f;
    const bias = field(gripControls(b, 'trigger').axis, 'Bias');
    bias.write(b, -8);
    expect([...b.slice(0x320, 0x322)]).toEqual([248, 31]);
  });

  it('flags both out of range and overlapping active positions in the draft only', () => {
    const b = demoBlock();
    const t = gripControls(b, 'trigger'), r = gripControls(b, 'brake');
    t.enable.write(b, 1); r.enable.write(b, 1);
    field(t.fields, 'Armed').write(b, 1);
    field(t.fields, 'Safe').write(b, 1);
    field(t.fields, 'First trigger line').write(b, 127);
    field(r.fields, 'First brake line').write(b, 127);
    field(zoneSettings(b, 1), 'First virtual button').write(b, 127);
    field(zoneSettings(b, 1), 'Conversion').write(b, 4);
    const text = reviewIssues(demoBlock(), b).join(' ');
    expect(text).toMatch(/Safe shares line 127 with axis 2/);
    expect(text).toMatch(/Brake shares line 127 with Safe/);
    expect(text).toMatch(/Armed falls outside/);
    expect(reviewIssues(b, b)).toEqual([]);
  });
});
