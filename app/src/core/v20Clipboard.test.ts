import { describe, expect, it } from 'vitest';
import { NG_RECORD } from './block';
import { logicBase, logicSignals, setLogicType } from './logic';
import { ngContact, ngLayer, ngOutput } from './v20';
import { ngWritePlan } from './v20Areas';
import { copyNgRecords, ngCopyRange, pasteNgRecords, type NgCopyArea } from './v20Clipboard';
import { ngDemo } from './v20Demo';
import { createGenerator, generatorStatus } from './v20Generator';
import { moveNgLight, ngLightAt, ngLights } from './v20Lighting';
import { ngClipboards } from '../ui/V20Clipboard';

describe('V20 range copy', () => {
  it('isolates each live clipboard, even when the same device name is reused', () => {
    const stored = ngClipboards('One', false), device = ngClipboards('One', true);
    expect(ngClipboards('Two', false).slots).toBe(stored.slots);
    expect(device.slots.Button).not.toBe(stored.slots.Button);
    expect(device.slots.Boolean).not.toBe(ngClipboards('One', true).slots.Boolean);
    expect(device.slots.Lighting).not.toBe(stored.slots.Lighting);
  });

  it.each(['contact', 'layer', 'output', 'all'] as const)('copies only the %s data, regardless of the original draft', area => {
    const source = ngDemo().data, dest = ngDemo().data;
    source.set([0x5c, 0x62, 0xdf], ngContact(10));
    source.set([0x68, 0xfa, 0x61], ngLayer(10));
    source.set([0x8e, 0xff], ngOutput(10));
    const expected = dest.slice(), initial = dest.slice();
    if (area === 'contact' || area === 'all') expected.set(source.slice(ngContact(10), ngContact(12)), ngContact(126));
    if (area === 'layer' || area === 'all') expected.set(source.slice(ngLayer(10), ngLayer(12)), ngLayer(126));
    if (area === 'output' || area === 'all') expected.set(source.slice(ngOutput(10), ngOutput(12)), ngOutput(126));
    const copy = copyNgRecords(source, area, 10, 11);
    source.fill(0);
    expect(() => pasteNgRecords(dest, copy, area, 127)).toThrow(/128/);
    expect(pasteNgRecords(dest, copy, area, 126)).toEqual(expected);
    expect(dest).toEqual(initial);
  });

  it('keeps encoder starts aligned and rejects incomplete pairs on either side', () => {
    const b = ngDemo().data;
    expect(ngCopyRange(b, 'contact', 5)).toEqual([4, 5]);
    expect(ngCopyRange(b, 'all', 4)).toEqual([4, 5]);
    for (const [first, last] of [[4, 4], [0, 4], [5, 5], [5, 6]]) {
      expect(() => copyNgRecords(b, 'contact', first, last)).toThrow(/both encoder/);
    }
    const copy = copyNgRecords(b, 'contact', 4, 5);
    for (const i of [3, 5, 31, 125]) expect(() => pasteNgRecords(b, copy, 'contact', i)).toThrow(/both encoder/);
    expect(pasteNgRecords(b, copy, 'contact', 126).slice(ngContact(126), ngContact(126) + 6)).toEqual(copy.parts[0]);
    expect(() => pasteNgRecords(b, copyNgRecords(b, 'contact', 9, 9), 'contact', 5)).toThrow(/both encoder/);
    expect(() => copyNgRecords(b, 'output', 5, 5)).not.toThrow();
    expect(() => copyNgRecords(b, 'layer', 5, 5)).not.toThrow();
  });

  it('cannot split a generator or mistake shared storage for a virtual action', () => {
    const b = ngDemo().data;
    createGenerator(b, 8);
    for (const area of ['layer', 'contact'] as const) {
      expect(() => copyNgRecords(b, area, 8, 8)).toThrow(/all three/);
      expect(() => pasteNgRecords(b, copyNgRecords(b, area, 2, 2), area, 8)).toThrow(/all three/);
    }
    const next = pasteNgRecords(b, copyNgRecords(b, 'all', 8, 8), 'all', 127);
    expect(generatorStatus(next, 127)).toBe('generator');
    expect(next.slice(ngLayer(127), ngLayer(128))).toEqual(b.slice(ngLayer(8), ngLayer(9)));
  });

  it('retains the two protected bits in each destination Boolean record', () => {
    const b = ngDemo().data, first = logicBase(0, b), last = logicBase(28, b);
    b[first + 7] |= 0xc3;
    b[first + 15] = 0x56;
    b[last + 7] = 0x40;
    b[last + 15] = 0x80;
    const copy = copyNgRecords(b, 'logic', 0, 1);
    expect(copy.parts[0][7]).toBe(3);
    const expected = b.slice();
    expected.set(b.slice(first, first + 16), last);
    expected[last + 7] = 0x43;
    expected[last + 15] = 0x96;
    expect(pasteNgRecords(b, copy, 'logic', 28)).toEqual(expected);
    expect(() => pasteNgRecords(b, copy, 'logic', 29)).toThrow(/30/);
  });

  it.each(['profile', 'controller'] as const)('copies to the end of %s lighting without touching the other list', area => {
    const b = ngDemo().data, count = ngLights[area].count;
    const other = area === 'profile' ? 'controller' : 'profile';
    const copy = copyNgRecords(b, other, 0, 1);
    const expected = b.slice();
    expected.set(copy.parts[0], ngLightAt(b, area, count - 2));
    const next = pasteNgRecords(b, copy, area, count - 2);
    expect(next).toEqual(expected);
    expect(ngWritePlan(b, next)[area === 'controller' ? 'profile' : 'global']).toBe(0);
    expect(() => pasteNgRecords(b, copy, area, count - 1)).toThrow();
    expect(() => moveNgLight(b, area, 0, count)).toThrow();
    expect(() => moveNgLight(b, area, 1, 2)).toThrow(/populated/);
    expect(() => moveNgLight(b, area, 0, 2)).toThrow(/one position/);
    setLogicType(next, 5, 2);
    next[logicBase(5, next) + 4] |= 7;
    expect(logicSignals(next, 5)[0].layer).toBe(7);
    const before = next.slice();
    moveNgLight(next, area, count - 2, count - 1);
    expect(next.slice(ngLightAt(b, area, count - 1), ngLightAt(b, area, count - 1) + 6)).toEqual(copy.parts[0].slice(0, 6));
    expect(next.slice(NG_RECORD + 0x470)).toEqual(before.slice(NG_RECORD + 0x470));
    moveNgLight(next, area, count - 1, count - 2);
    expect(next).toEqual(before);
  });

  it('refuses mismatched firmware, type, incomplete and unrelated tables without changing the destination', () => {
    const b = ngDemo().data, original = b.slice(), copy = copyNgRecords(b, 'layer', 30, 31);
    expect(() => pasteNgRecords(b, { ...copy, type: 2 }, 'layer', 1)).toThrow(/controller type/);
    expect(() => pasteNgRecords(b, { ...copy, firmware: 0 }, 'layer', 1)).toThrow(/firmware/);
    expect(() => pasteNgRecords(b, { ...copy, parts: [] }, 'layer', 1)).toThrow(/incomplete/);
    expect(() => pasteNgRecords(b, copy, 'contact', 1)).toThrow(/table/);
    expect(() => pasteNgRecords(b, copy, 'layer', 30)).toThrow(/already/);
    for (const i of [-1, 128, 1.5, NaN]) expect(() => copyNgRecords(b, 'output', i, i)).toThrow();
    expect(() => copyNgRecords(b, 'foo' as NgCopyArea, 0, 1)).toThrow();
    expect(b).toEqual(original);
  });
});
