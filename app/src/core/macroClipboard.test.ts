import { expect, it } from 'vitest';
import { copyMacros, endOfChain, pasteMacros } from './macroClipboard';
import { assignStep, emptyBank, enabled, enableBank, macroOptions, setOptions, stepAt, stepInfo, timeAt, timing } from './macros';
import { demoBlock } from './mock';
import { logicalEntry } from './schema';

it('relocates calls within a copy, preserves repeat and maps occupied timing sets by duration', () => {
  const src = emptyBank(), dst = emptyBank();
  enableBank(src, true);
  assignStep(src, 0, 0, 'macro'); src[1] |= 128;
  assignStep(src, 1, 0, 'button');
  src[timeAt(0)] = 0x85;
  setOptions(src, 0, 0, true);
  expect(endOfChain(src, 0)).toBe(1);
  const copy = copyMacros(src, 0, 1);
  src.fill(0);
  assignStep(dst, 0, 0, 'button');
  assignStep(dst, 1, 0, 'button');
  setOptions(dst, 1, 1, false);
  const { next, changed, relocated } = pasteMacros(dst, copy, 6);
  expect(changed).toEqual([2]);
  expect(relocated).toBe(1);
  expect(enabled(next)).toBe(false);
  expect(stepInfo(next, 6, 0)).toMatchObject({ target: 7, label: 'Macro 8 · repeat' });
  expect(macroOptions(next, 6)).toEqual({ next: true, set: 2 });
  expect(macroOptions(next, 7)).toEqual({ next: false, set: 2 });
  expect(timing(next, 2)).toEqual({ press: 50, release: 100 });
  for (let i = 0; i < 2; i++) expect(timing(next, i)).toEqual(timing(dst, i));
  expect(timing(dst, 2).press).toBe(100);
});

it('keeps blank rows empty and locates already matching durations before allocating a new pair', () => {
  const a = emptyBank(), b = emptyBank();
  assignStep(a, 0, 0, 'key');
  a[timeAt(0)] = 0x85;
  assignStep(a, 2, 0, 'button');
  setOptions(a, 2, 3, false);
  for (let i = 0; i < 8; i++) {
    b[timeAt(i)] = 130 + i;
    assignStep(b, 10 + i, 0, 'button');
    setOptions(b, 10 + i, i, false);
  }
  const clip = copyMacros(a, 0, 2);
  expect(() => pasteMacros(b, clip, 0)).toThrow(/unused timing/);
  const byNumber = pasteMacros(b, clip, 0, false);
  expect(byNumber.changed).toEqual([]);
  expect(macroOptions(byNumber.next, 0).set).toBe(0);
  b[timeAt(7)] = 1; // 1 × 100 ms matches the source's 10 × 10 ms.
  const result = pasteMacros(b, clip, 0);
  expect(result.changed).toEqual([]);
  expect(macroOptions(result.next, 0).set).toBe(3);
  expect(macroOptions(result.next, 1).set).toBe(0);
  expect(macroOptions(result.next, 2).set).toBe(7);
});

it('ends a partial continuation, reviews incoming assignments and rejects a newly circular call', () => {
  const src = emptyBank(), dst = emptyBank(), profile = demoBlock();
  assignStep(src, 0, 0, 'macro'); setOptions(src, 0, 0, true);
  const clip = copyMacros(src, 0, 0);
  profile.set([0x76, 117], logicalEntry(4));
  assignStep(dst, 3, 0, 'macro'); dst[stepAt(3, 0) + 1] = 117;
  assignStep(dst, 117, 0, 'button');
  const result = pasteMacros(dst, clip, 117, true, profile);
  expect(result).toMatchObject({ outside: [2], occupied: [118], callers: [4], lines: [5], truncated: true });
  expect(macroOptions(result.next, 117).next).toBe(false);
  expect(() => pasteMacros(dst, clip, 1)).toThrow(/Circular/);
  expect(() => pasteMacros(dst, copyMacros(src, 0, 1), 117)).toThrow(/118/);
  profile[9] = 0x19;
  expect(() => pasteMacros(dst, clip, 32, true, profile)).toThrow(/32/);
  expect(() => copyMacros(src, 2, 1)).toThrow();
});
