import { expect, it } from 'vitest';
import { eventAt, ledCount } from './lighting';
import { logicBase, logicExtension } from './logic';
import { demoBlock } from './mock';
import { extensionEntry } from './physical';
import { copyRecords, pasteRecords } from './recordClipboard';
import { logicalEntry, physicalEntry } from './schema';

it('transfers one snapshot across devices, protects encoder pairs and preserves both original profiles', () => {
  const b = demoBlock(), to = demoBlock(), original = to.slice();
  b.set([81, 82, 83, 84], extensionEntry(0));
  const copy = copyRecords(b, 'buttons', 0, 1);
  expect(() => copyRecords(b, 'buttons', 0, 0)).toThrow(/two-line/);
  expect(() => copyRecords(b, 'buttons', 1, 1)).toThrow(/two-line/);
  b.fill(0);
  expect(() => pasteRecords(to, copy, 125)).toThrow(/odd/);
  expect(() => pasteRecords(to, copy, 127)).toThrow(/beyond/);
  expect(() => pasteRecords(to, copy, 1)).toThrow(/two-line/);
  const result = pasteRecords(to, copy, 126);
  const expected = original.slice();
  for (const at of [physicalEntry, logicalEntry]) expected.set(original.slice(at(0), at(0) + 4), at(126));
  expected.set([81, 82, 83, 84], extensionEntry(126));
  expect(result).toEqual(expected);
  expect(to).toEqual(original);
  expect(b.every(x => !x)).toBe(true);
});

it('copies one layer of a paired line without changing the other layer', () => {
  for (const length of [1024, 2048, 4096]) {
    const b = demoBlock().slice(0, length);
    const expected = b.slice();
    expected.set(b.slice(logicalEntry(1), logicalEntry(2)), logicalEntry(15));
    expect(pasteRecords(b, copyRecords(b, 'buttons', 1, 1, 'logical'), 15)).toEqual(expected);
    const to = pasteRecords(b, copyRecords(b, 'buttons', 0, 1, 'physical'), 42);
    expect(to.slice(logicalEntry(0), logicalEntry(127) + 2)).toEqual(b.slice(logicalEntry(0), logicalEntry(127) + 2));
  }
});

it('preserves reserved Boolean extension bits on the destination', () => {
  const src = demoBlock(), dst = demoBlock();
  src.fill(0xff, logicExtension(2), logicExtension(4));
  src.fill(0x23, logicBase(2), logicBase(4));
  dst.fill(0, logicExtension(28), logicExtension(29) + 4);
  dst[logicExtension(29) + 2] = 41;
  const result = pasteRecords(dst, copyRecords(src, 'logic', 2, 3), 28);
  expect([...result.slice(logicExtension(28), logicExtension(29) + 4)]).toEqual([248, 255, 0, 224, 248, 255, 41, 224]);
  expect(result.slice(logicBase(28), logicBase(29) + 8).every(v => v === 0x23)).toBe(true);
});

it('copies only selected LED rules and refuses incompatible or out-of-range destinations', () => {
  const src = demoBlock(), last = ledCount(src) - 1;
  const copy = copyRecords(src, 'leds', 0, 1);
  const expected = src.slice();
  expected.set(src.slice(eventAt(0), eventAt(2)), eventAt(last - 1));
  expect(pasteRecords(src, copy, last - 1)).toEqual(expected);
  expect(() => pasteRecords(src, copy, last)).toThrow(/beyond/);
  expect(() => pasteRecords(src.slice(0, 2048), copy, 2)).toThrow(/format/);
  src[8] ^= 1;
  expect(() => pasteRecords(src, copy, 2)).toThrow(/firmware/);
  const classic = src.slice(0, 1024);
  const two = copyRecords(classic, 'leds', 0, 1);
  expect(pasteRecords(classic, two, 10).slice(-12)).toEqual(two.parts[0].bytes);
  expect(() => pasteRecords(classic, two, 11)).toThrow(/beyond entry 12/);
  expect(() => copyRecords(classic, 'leds', 0, 12)).toThrow();
  expect(() => copyRecords(src, 'logic', 2, 1)).toThrow();
  expect(() => copyRecords(src, 'buttons', -1, 2)).toThrow();
});
