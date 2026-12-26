import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { logicFields, setLogicType } from './logic';
import { setOutputAt } from './outputs';
import { field } from './testFields';
import { ngAdvanced, ngContact, ngLayer, ngOutput, ngVirtual } from './v20';
import { setNgFunction } from './v20Buttons';
import { ngDemo } from './v20Demo';
import { createGenerator } from './v20Generator';
import { ngReviewIssues } from './v20Review';
import { ngUnitFields } from './v20Units';

describe('V20 review', () => {
  it('flags newly introduced or pasted assignments that VKBDevCfg cannot reopen reliably', () => {
    const before = ngExample();
    before[3072 + 12] = 1;
    const b = before.slice();
    b.set([0x5a, 0xff, 0xff], ngContact(126));
    b.set([0xf0, 0x7f, 2], ngContact(127));
    b.set([0x19, 7, 121], ngLayer(2));
    b.set([0xf1, 0xff, 0xe6], ngLayer(3));
    b.set([0xf1, 0x7f, 0xa8], ngContact(4));
    expect(ngReviewIssues(before, b)).toEqual([
      expect.stringMatching(/Virtual 3.*cyclic/), expect.stringMatching(/Virtual 3.*Reverse/),
      expect.stringMatching(/Virtual 4.*ButtonCS.*zero/), expect.stringMatching(/Physical 5.*cyclic switch 9/),
      expect.stringMatching(/Physical 5.*ButtonCS.*zero/),
      expect.stringMatching(/Physical 127.*reverses the Slave flag/), expect.stringMatching(/Physical 128.*ButtonS.*zero/),
    ]);
    expect(ngReviewIssues(b, b.slice())).toEqual([]);
  });

  it('reports unknown and inactive combine assignments and incorrect FA3 percentages', () => {
    const before = ngExample(), b = before.slice();
    b[ngVirtual(0) + 7] = 8;
    b[ngVirtual(20) + 7] = 0xae;
    b[ngVirtual(21) + 9] = 101;
    expect(ngReviewIssues(before, b)).toEqual([
      expect.stringMatching(/Combine 8.*off.*1/), expect.stringMatching(/Input 21.*assignment 14/), expect.stringMatching(/Input 22.*FA3/),
    ]);
    expect(ngReviewIssues(b, b)).toEqual([]);
  });

  it('reports new cross-table conflicts, even when one side was left untouched', () => {
    const original = ngDemo().data, b = original.slice();
    field(logicFields(b, 0).output, 'Output number').write(b, 31);
    expect(ngReviewIssues(original, b)).toEqual(['Boolean 1 · Virtual line 31 is also used by Zones 1.']);
    setLogicType(b, 0, 0);
    expect(ngReviewIssues(original, b).join()).toMatch(/inactive record/);
    expect(ngReviewIssues(b, b)).toEqual([]);
    const copy = b.slice();
    ngUnitFields(0).axis.write(copy, 32);
    expect(ngReviewIssues(b, copy)).toEqual([expect.stringMatching(/Unit 1.*32 axes/)]);
    expect(() => ngReviewIssues(copy, b.slice(0, 4096))).toThrow(/V20/);
  });

  it('checks interface changes, shared options and conditional virtual storage', () => {
    const before = ngExample();
    before[11] = 12;
    setOutputAt(before, ngOutput(127), 'key');
    const draft = before.slice();
    draft[11] = 0;
    draft[0x34] = 5;
    draft[0x17] |= 1;
    const issues = ngReviewIssues(before, draft).join('\n');
    expect(issues).toContain('Logical button 128 · Keyboard');
    expect(issues).toContain('Always-on mouse');
    expect(issues).toContain('System controls');
    const other = ngDemo().data;
    const disabled = other.slice();
    ngAdvanced.write(disabled, 0);
    expect(ngReviewIssues(other, disabled)).toEqual([expect.stringMatching(/turned off/)]);
    const gen = disabled.slice();
    createGenerator(gen, 8);
    expect(ngReviewIssues(disabled, gen)).toEqual([]);
    setNgFunction(gen, 'layer', 9, 'profile');
    expect(ngReviewIssues(disabled, gen)).toEqual([expect.stringMatching(/virtual button functions/)]);
  });

  it('detects incompatible revisions and invalid circular bindings while preserving input bytes', () => {
    const before = ngDemo().data, b = before.slice();
    b[7] ^= 1;
    b[ngVirtual(31) + 5] |= 64;
    b[ngVirtual(31) + 3] = 31;
    const snapshot = b.slice();
    expect(ngReviewIssues(before, b)).toEqual([expect.stringMatching(/firmware differs/), expect.stringMatching(/Input 32.*different axis/)]);
    expect(b).toEqual(snapshot);
    const noise = b.map((_, i) => ((i * 101) ^ i >> 3) & 255);
    expect(() => ngReviewIssues(before, noise)).not.toThrow();
  });
});
