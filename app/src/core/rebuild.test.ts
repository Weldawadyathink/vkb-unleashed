import { describe, expect, it } from 'vitest';
import { blockCrcOk, firmwareWord, profileSizes, transferRefusal, withFixedCrc, writeRefusal } from './block';
import { setCurveOn } from './curve';
import { importSettings } from './draft';
import { demoBlock } from './mock';
import { assignOutput, fieldsForOutput, keyboardShortcut } from './outputs';
import { planRebuild, rebuildRefusal } from './rebuild';
import { curveBase, curveNumberAt, extensionEntry, logicalAxisBase, logicalEntry, physicalAxisBase, physicalEntry, setLogicalButton } from './schema';

const previous = (b: Uint8Array) => {
  const copy = b.slice();
  copy.set([0x65, 0x21], 8);
  return copy;
};
function rebuildAll(current: Uint8Array, source: Uint8Array) {
  const plan = planRebuild(current, withFixedCrc(source));
  return { ...plan, result: plan.apply(new Set(plan.changes.keys())) };
}

describe('rebuild named settings after a firmware change', () => {
  it.each(profileSizes)('edits only the selected fields against the %i-byte target', size => {
    const b = withFixedCrc(demoBlock().slice(0, size)), incoming = previous(b), expected = b.slice();
    // Deliberately alter interfaces, unknown bits, calibration and module addresses.
    for (const at of [0xb, 0xc, 0x10, 0x17, 0x1c, 0x1d, 0x32c, 0x32f, 0x330, 0x3b8, physicalAxisBase(0) + 5,
      logicalAxisBase(0) + 7, 0x7ff, extensionEntry(8), 0x9ff, 0xf80]) if (at < size) incoming[at] ^= 255;
    const apply = (d: Uint8Array) => {
      d[logicalAxisBase(0)] ^= 64;
      d[logicalAxisBase(1) + 3] = 12;
      if (size > 1024) d[curveNumberAt(3) + 1] = 34;
      d[0x1a] ^= 32;
      d[0x14] = 41;
      d[physicalEntry(8)] = 0x80 | 32;
      setLogicalButton(d, 9, 24);
    };
    apply(incoming); apply(expected);
    incoming[0x1a] ^= 15;
    incoming[physicalEntry(8) + 1] ^= 128;
    const old = withFixedCrc(incoming);
    expect(writeRefusal(b, old)).toMatch(/firmware/);
    expect(() => importSettings(b, old, 'full')).toThrow(/firmware/);
    const plan = planRebuild(b, old);
    expect(plan.apply(new Set())).toEqual(b);
    expect(plan.changes.map(c => c.group)).toEqual(expect.arrayContaining(['axes','shift','outputs','timing']));
    const one = plan.apply(new Set([plan.changes.findIndex(c => c.group === 'outputs')]));
    const target = b.slice();
    setLogicalButton(target, 9, 24);
    expect(one).toEqual(withFixedCrc(target));
    expect(() => plan.apply(new Set([999]))).toThrow(/Unknown/);
    const rebuilt = plan.apply(new Set(plan.changes.keys()));
    expect(rebuilt).toEqual(withFixedCrc(expected));
    expect(blockCrcOk(rebuilt)).toBe(true);
    expect(transferRefusal(b, rebuilt)).toBeNull();
    expect(firmwareWord(old)).toBe(0x2165);
    expect(old).toEqual(withFixedCrc(incoming));
  });

  it('refuses cross-generation, unknown firmware, invalid checksum, identity and hardware mismatches', () => {
    const b = demoBlock(), source = withFixedCrc(previous(b));
    expect(rebuildRefusal(b, b)).toMatch(/matches/);
    expect(rebuildRefusal(b, previous(b))).toMatch(/checksum/);
    expect(rebuildRefusal(previous(b), source)).toMatch(/damaged/);
    expect(rebuildRefusal(b, source.slice(0, 1024))).toMatch(/1024/);
    for (const [at, delta] of [[0, 1], [2, 1], [3, 1], [9, 0x10], [0x332, 1], [0x333, 0x20], [0x334, 1], [0x339, 8]]) {
      const damaged = source.slice(); damaged[at] ^= delta;
      expect(() => planRebuild(b, withFixedCrc(damaged))).toThrow();
    }
  });

  it('handles dual buttons, hats and shortcuts separately while protecting special functions', () => {
    const b = demoBlock();
    b[0xb] |= 12;
    assignOutput(b, 4, 'macro');
    const src = previous(b);
    setLogicalButton(src, 0, 30);
    fieldsForOutput(src, 0)[1].write(src, 34);
    assignOutput(src, 1, 'hat');
    fieldsForOutput(src, 1)[1].write(src, 3);
    keyboardShortcut(src, 2, 7, 5);
    assignOutput(src, 3, 'system');
    setLogicalButton(src, 4, 12);
    src.set([0x81, 128], logicalEntry(5));
    src.set([0x7f, 128], logicalEntry(6));
    src.set([0x74, 0xbf], logicalEntry(7));
    src[physicalEntry(8)] = 0x80 | 2;
    src.set([0x65, 0xff], logicalEntry(9)); // Keyboard Power
    src.set([0x67, 0xff], logicalEntry(10)); // F13 is disabled
    const { result, changes, skipped } = rebuildAll(withFixedCrc(b), src);
    expect(changes.map(c => c.group)).toEqual(['outputs', 'outputs', 'keys']);
    expect(skipped).toHaveLength(8);
    const expected = b.slice();
    expected.set(src.slice(logicalEntry(0), logicalEntry(3)), logicalEntry(0));
    expect(result).toEqual(withFixedCrc(expected));
    b[0xb] &= ~4;
    expect(rebuildAll(withFixedCrc(b), src).changes.some(c => c.group === 'keys')).toBe(false);
  });

  it('requires compatible axis partners and sensor topology for gains and deadzones', () => {
    const b = demoBlock();
    setCurveOn(b, 0, true);
    b[logicalAxisBase(1) + 1] |= 64;
    b[logicalAxisBase(1) + 3] = 0;
    const src = previous(b);
    src[curveBase(0)] = 75;
    src[logicalAxisBase(1) + 4] = 63;
    const check = () => rebuildAll(withFixedCrc(b), src);
    expect(check().changes.map(c => c.group)).toEqual(['axes', 'curves']);
    expect(check().result[logicalAxisBase(1) + 3]).toBe(0);
    src[logicalAxisBase(1) + 3] = 2;
    src[0xd] ^= 1;
    expect(check().changes).toEqual([]);
    src[logicalAxisBase(1) + 3] = 0;
    src[0xd] ^= 1;
    src[physicalAxisBase(0)] ^= 8;
    expect(check().changes).toEqual([]);
    expect(check().skipped).toHaveLength(3);
  });

  it('compares the targets of button-controlled curves before carrying gains across firmware', () => {
    const b = demoBlock();
    setCurveOn(b, 0, true);
    b.set([0x68, 1], physicalEntry(50));
    const src = previous(b);
    src[curveBase(0)] = 68;
    const check = () => rebuildAll(withFixedCrc(b), src);
    expect(check().changes[0].label).toContain('Button lines 51');
    src[physicalEntry(50) + 1] ^= 128;
    expect(check().changes).toHaveLength(0);
    expect(check().skipped.join()).toContain('Button switches');
    src[physicalEntry(50) + 1] ^= 128;
    src[physicalAxisBase(1)] ^= 8;
    expect(check().changes).toHaveLength(0);
  });

  it('never interprets encoder continuations or changed physical functions as ordinary Shift keys', () => {
    const b = demoBlock(), src = previous(b);
    b.set([0xff, 0x7f], physicalEntry(1));
    src.set([0x86, 38], physicalEntry(1));
    src.set([0x34, 10], physicalEntry(9));
    expect(rebuildAll(withFixedCrc(b), src).changes).toEqual([]);
  });
});
