import { describe, expect, it } from 'vitest';
import { CLASSIC_SIZE, XT_SIZE } from './block';
import { freeLine, miniStick, rowSends, setMiniStick } from './chart';
import { eventSettings, newEvent } from './lighting';
import { miniSwitchLines, miniSwitchWarnings } from './miniSwitch';
import { demoBlock } from './mock';
import { assignPhysical, extensionEntry, physicalSettings, referencedLines } from './physical';
import { reviewIssues } from './review';
import { physicalEntry } from './schema';
import { checkValues, field } from './testFields';

const wired = (n: number) => n < 41, click = 13;
const at = physicalEntry(click - 1), ext = extensionEntry(click - 1);
function editor(version = 0x220c, size = 4096) {
  const b = demoBlock().slice(0, size);
  b[8] = version & 255; b[9] = version >> 8;
  const fields = () => physicalSettings(b, click - 1);
  return { b, fields, edit: (name: string, n: number) => field(fields(), name).write(b, n) };
}

describe('mini-stick modes', () => {
  it('round trips all cyclic, tempo and modifier parameters at the right firmware boundaries', () => {
    const { b, fields, edit } = editor(0x2210);
    const original = b.slice();
    expect(field(fields(), 'Position count').read(b)).toBe(1);
    edit('Position count', 4); expect(b[at + 1]).toBe(0x84);
    edit('Position count', 1); expect(b).toEqual(original);
    edit('POV number', 3); edit('POV only', 1);
    b[ext] |= 0xf8;
    expect(rowSends(b, click).text).toBe('Switches POV 3');
    for (const mode of [0, 1, 2, 3, 4, 5]) {
      edit('Switch mode', mode);
      checkValues(b, fields());
      expect(b[at + 1] & 3).toBe(2);
      expect(b[ext] & 0xf9).toBe(0xf9);
      if (mode === 3 || mode === 4) expect(fields().some(f => f.label === 'Start in hat mode')).toBe(false);
      if (mode === 2 || mode === 5) {
        edit('Position count', 3);
        expect(b[ext]).toBe(0xfd);
        edit('Short press', 0); expect(b[at + 1] & 0x60).toBe(0);
        edit('Short press', 1); expect(b[at + 1] & 0x60).toBe(0x20);
      }
    }
    expect(b[ext + 1]).toBe(original[ext + 1]);
    expect(b.slice(at + 2, ext)).toEqual(original.slice(at + 2, ext));
    expect(b.slice(ext + 1)).toEqual(original.slice(ext + 1));
  });

  it('keeps older versions and shorter profiles out of the extension', () => {
    for (const [version, size] of [[0x219e, 4096], [0x219f, 4096], [0x2200, 4096], [0x220f, 4096], [0x2210, XT_SIZE], [0x2210, CLASSIC_SIZE]]) {
      const { b, fields, edit } = editor(version, size);
      const enabled = (label: string) => fields().some(f => f.label === label);
      expect(enabled('POV only')).toBe(version >= 0x2200 && size === 4096);
      expect(enabled('Position count')).toBe(version >= 0x219f);
      edit('Switch mode', 2);
      expect(enabled('Position count')).toBe(false);
      checkValues(b, fields());
      if (version < 0x2200) {
        assignPhysical(b, click - 1, 'miniHat');
        expect(enabled('Position count')).toBe(false);
        edit('Switch mode', 1); edit('Position count', 4);
        expect(b[at + 1]).toBe(0x64);
      }
    }
  });

  it('shows only new duplicate assignments in review and ignores paired contact data', () => {
    const initial = demoBlock(), b = initial.slice();
    b.set([0x61, 0, 0x2e, 0xe4], physicalEntry(96));
    expect(miniSwitchLines(b)).toEqual([13]);
    assignPhysical(b, 99, 'mini');
    expect(miniSwitchWarnings(b, 100)[0]).toMatch(/13, 100.*POV 1/);
    expect(miniSwitchWarnings(b, 99)).toHaveLength(0);
    expect(reviewIssues(initial, b).join()).toContain('POV 1');
    expect(reviewIssues(b, b)).toEqual([]);
    field(physicalSettings(b, 99), 'POV number').write(b, 2);
    expect(miniSwitchWarnings(b)).toEqual([]);
    assignPhysical(b, 100, 'mini');
    expect(miniSwitchWarnings(b, 13).join()).toContain('at most two');
  });
});

describe('control-map mini-stick shortcut', () => {
  it('leaves custom switch modes, additional switches and non-button contacts untouched', () => {
    for (const change of [
      (b: Uint8Array) => { b[at + 1] = 0xe5; },
      (b: Uint8Array) => { b[ext] = 1; },
      (b: Uint8Array) => { b[at + 1] = 0x8c; },
      (b: Uint8Array) => { b[at + 1] = 0xc4; },
      (b: Uint8Array) => { b.set([0x2e, 0xe5], physicalEntry(119)); },
      (b: Uint8Array) => { b.set([0x61, 0, 0x2e, 0xe4], physicalEntry(11)); },
      (b: Uint8Array) => { b.set([0x50, 83], at); },
    ]) {
      const b = demoBlock();
      change(b);
      const original = b.slice();
      expect(miniStick(b, click, wired)).toBeNull();
      expect(() => setMiniStick(b, original, click, 'hat', wired)).toThrow(/Buttons/);
      expect(b).toEqual(original);
    }
  });
  it('does not clear paired bytes or use a spare line already monitored by lighting', () => {
    const b = demoBlock(), pair = physicalEntry(90);
    b.set([0x63, 94, 0x2e, 0xe4], pair);
    const old = freeLine(b, wired)!;
    newEvent(b, 51);
    for (const trigger of [5, 6, 7, 18, 19]) {
      field(eventSettings(b, 51).source, 'Trigger').write(b, trigger);
      eventSettings(b, 51).source[1].write(b, old);
      expect(referencedLines(b).has(old)).toBe(true);
      expect(freeLine(b, wired)).not.toBe(old);
    }
    const target = freeLine(b, wired)!;
    b[extensionEntry(target - 1)] = 0x99;
    const before = b.slice();
    setMiniStick(b, before, click, 'hat', wired);
    expect(miniSwitchLines(b)).toEqual([target]);
    expect(b[extensionEntry(target - 1)]).toBe(0x98);
    expect(b.slice(pair, pair + 4)).toEqual(before.slice(pair, pair + 4));
    expect(miniStick(b, click, wired)).toBe('hat');
    eventSettings(b, 51).source[1].write(b, target);
    expect(miniStick(b, click, wired)).toBeNull();
  });
});
