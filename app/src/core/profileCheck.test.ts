import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { BLOCK_SIZE, CLASSIC_SIZE, NG_PAIR, XT_SIZE } from './block';
import { ENABLED, NEW_DETENTS } from './detents';
import { ledCount, eventAt } from './lighting';
import { logicBase } from './logic';
import { demoBlock } from './mock';
import { outputAddress, setOutputAt } from './outputs';
import { checkProfile } from './profileCheck';
import { physicalEntry } from './schema';
import { ngLayer, ngVirtual } from './v20';
import { ngLightAt, ngLights } from './v20Lighting';

describe('complete profile check', () => {
  it('compares an edit to the same position and value without mutating either profile', () => {
    const original = demoBlock();
    expect(checkProfile(original)).toEqual([]);
    original.set([0x2e, 0xe8], physicalEntry(33));
    const draft = original.slice();
    draft.set([0x2e, 0xe8], physicalEntry(34));
    draft[0xb] &= ~12;
    setOutputAt(draft, outputAddress(draft, 27), 'key');
    const before = [original.slice(), draft.slice()];
    const result = checkProfile(draft, original);
    expect(result).toContainEqual(expect.objectContaining({ kind: 'conflict', message: expect.stringMatching(/Keyboard/), added: true }));
    for (const index of [33, 34]) expect(result).toContainEqual(expect.objectContaining({
      kind: 'stored', target: { section: 'contact', index }, message: expect.stringContaining('Short press · 3'), added: index === 34
    }));
    expect([original, draft]).toEqual(before);
    expect(checkProfile(original, draft).some(item => item.kind === 'stored' && item.added)).toBe(false);
  });

  it.each([CLASSIC_SIZE, XT_SIZE])('does not read past a %i-byte file and identifies unlisted light triggers', size => {
    const b = demoBlock().slice(0, size);
    b.set(size === CLASSIC_SIZE ? [0, 0x20] : [0x80, 0x20], 8);
    const last = ledCount(b) - 1;
    b.set([2, 0, 4, 0x3e, 9, 11], eventAt(last));
    b.set([0xff, 0xfe], outputAddress(b, 61));
    const findings = checkProfile(b);
    expect(findings).toContainEqual(expect.objectContaining({
      target: { section: 'light', index: last }, message: expect.stringContaining('Trigger · 30')
    }));
    expect(findings).toContainEqual(expect.objectContaining({ target: { section: 'output', index: 61 } }));
    expect(findings.some(item => item.target?.section === 'input' && item.target.index >= (size === CLASSIC_SIZE ? 8 : 16))).toBe(false);
    expect(findings.every(item => !item.added)).toBe(true);
  });

  it('ignores inactive timing and unused destinations in an off rule', () => {
    const b = demoBlock();
    b.set([0, 1, 0, 254, 54, 14, 0, 3], logicBase(3, b));
    expect(checkProfile(b).filter(item => item.area === 'Boolean 4')).toEqual([]);
  });

  it('keeps both V20 records, light lists, line maps and inputs separate', () => {
    const original = ngExample(), b = original.slice();
    expect(checkProfile(original)).toEqual([]);
    b[ngLayer(20)] = 0x3f;
    b[ngVirtual(31) + 9] = 170;
    for (const table of ['controller', 'profile'] as const) b.set([2, 0, 4, 0x3e, 9, 11], ngLightAt(b, table, 0));
    const findings = checkProfile(b, original);
    expect(findings).toContainEqual(expect.objectContaining({ message: expect.stringMatching(/Input 32 · FA3/), added: true }));
    for (const index of [0, ngLights.controller.count]) expect(findings).toContainEqual(expect.objectContaining({
      target: { section: 'light', index }, message: expect.stringContaining('Trigger · 30'), added: true
    }));
    expect(findings).toContainEqual(expect.objectContaining({ target: { section: 'layer', index: 20 }, added: true }));
    expect(findings.some(item => item.target?.section === 'contact')).toBe(false);
  });

  it('inspects detents only when the layout is known', () => {
    const b = demoBlock();
    ENABLED.write(b, 1); NEW_DETENTS.write(b, 1);
    b.fill(255, 0xd80, 0xd80 + 50);
    expect(checkProfile(b).some(item => /invalid offsets/.test(item.message))).toBe(false);
    expect(checkProfile(b, b, 'tecs').some(item => /invalid offsets/.test(item.message))).toBe(true);
  });

  it.each([CLASSIC_SIZE, XT_SIZE, BLOCK_SIZE, NG_PAIR])('safely inspects unexpected values throughout %i bytes', length => {
    for (const pattern of [() => 255, (i: number) => (i * 121 + (i >> 3)) & 255]) {
      const b = Uint8Array.from({ length }, (_, i) => pattern(i));
      const before = b.slice();
      const result = checkProfile(b, before);
      expect(result.length).toBeGreaterThan(0);
      expect(result.some(item => item.added)).toBe(false);
      expect(b).toEqual(before);
    }
  });

  it('rejects mixed formats and truncated buffers', () => {
    expect(() => checkProfile(ngExample(), demoBlock())).toThrow(/same format/);
    expect(() => checkProfile(new Uint8Array(3072))).toThrow(/complete/);
  });
});
