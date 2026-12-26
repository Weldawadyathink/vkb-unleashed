import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { readMacros, writeMacros } from '../macroTransfer';
import { connectDemo } from '../session';
import { createArchive, readArchive } from './backup';
import { CLASSIC_SIZE } from './block';
import { convertedDurations, legacyFields, legacyTiming, setLegacyCode } from './legacyTimes';
import { importRecovery, listBanks } from './library';
import { createLibraryZip, mergePlan, portableItems, readLibraryZip } from './libraryTransfer';
import { composeShortcuts } from './macroBuilder';
import { copyMacros, pasteMacros } from './macroClipboard';
import { macroDifferences } from './macroDifferences';
import { planConversion } from './macroFormat';
import {
  assignStep, bankForWrite, emptyBank, enableBank, enabled, legacyMacroProfile, macroOptions, macroProblems,
  macroSupport, sequence, setOptions, timing, validateBank, validMarker,
} from './macros';
import { demoBlock, MockStick } from './mock';
import { checkValues } from './testFields';

const classic = (version = 0x1852) => {
  const b = demoBlock().slice(0, CLASSIC_SIZE);
  b.set([version & 255, version >> 8], 8);
  return b;
};

describe('Legacy macro timings', () => {
  it('keeps adjacent data intact through the full 8 × 4 interval table in all eight sets', () => {
    const b = emptyBank(true);
    for (let i = 0; i < 8; i++) {
      const fields = legacyFields(i);
      checkValues(b, fields);
      b[0x3b8 + i] = i << 5;
      const before = b.slice();
      for (const [repeat, total] of [16, 25, 50, 100, 150, 250, 500, 1000].entries()) {
        fields[0].write(b, repeat);
        for (const [mode, up] of [10, Math.floor(total / 4), Math.floor(total / 2), total - 10].entries()) {
          fields[1].write(b, mode);
          expect(fields[0].read(b)).toBe(repeat);
          expect(fields[1].read(b)).toBe(mode);
          expect(timing(b, i, true)).toEqual({ press: total - up, release: up });
          expect(b[0x3b8 + i]).toBe((i << 5) + (31 - 4 * repeat - mode));
        }
      }
      expect(b).toEqual(before);
    }
    expect(() => setLegacyCode(b, 8, 0)).toThrow();
    expect(() => setLegacyCode(b, 0, 32)).toThrow();
  });
  it('previews VKB rounding, including zero presses and 25 ms converted to 200 ms, without mutating the original', () => {
    const b = emptyBank(true);
    enableBank(b, true, true);
    b[0x3fc] = 0x13;
    assignStep(b, 0, 0, 'key');
    setOptions(b, 117, 7, false);
    let changed = 0, zero = 0, extended = 0;
    for (let code = 0; code < 32; code++) {
      setLegacyCode(b, 0, code);
      const before = b.slice(), plan = planConversion(b, true);
      const { original, press, release } = convertedDurations(b, 0);
      expect(plan.sets[0].to).toEqual({ press, release });
      if (original.press + original.release === 25 && press + release === 200) extended++;
      if (!press) expect(macroProblems(plan.next).errors.join()).toContain('Timing set 1');
      changed += plan.changes;
      zero += plan.invalid;
      expect(enabled(plan.next)).toBe(false);
      expect(plan.next[0]).toBe(b[0]);
      expect(macroOptions(plan.next, 117)).toEqual({ next: false, set: 7 });
      expect(b).toEqual(before);
    }
    expect({ changed, zero, extended }).toEqual({ changed: 16, zero: 2, extended: 3 });
  });
  it('distinguishes the shared A5 byte and disables converted drafts in both formats', () => {
    const b = emptyBank();
    b[0x3b0] = 0xa5;
    expect(validMarker(b, true)).toBe(true);
    expect(enabled(b, true)).toBe(true);
    expect(enabled(b)).toBe(false);
    expect(timing(b, 0).press).toBe(370);
    enableBank(b, true);
    b.set([0x85, 0x85], 2 + 0x3b0);
    const { next, sets } = planConversion(b, false);
    expect(sets[0].changed).toBe(true);
    expect(sets[1].changed).toBe(false);
    expect(timing(next, 1, true)).toEqual({ press: 50, release: 50 });
    expect(enabled(next, true)).toBe(false);
    expect(enabled(next)).toBe(false);
    expect(b[0x3fc]).toBe(0xa5);
    next[0x3fc] = 0x12;
    expect(validateBank(next)).toBe(next);
    expect(() => validateBank(next, false)).toThrow('marker');
    expect(() => bankForWrite(b, next)).toThrow('older macro');
  });
  it('previews, composes and transfers shortcuts using exact durations unless the user selects destination timings', () => {
    const b = emptyBank(true);
    setLegacyCode(b, 7, 5);
    const { block, duration } = composeShortcuts(b, undefined, 0, 7, [{ usage: 4, modifiers: 1, pause: 0 }], true);
    expect(duration).toBe(25);
    expect(sequence(block, 0, true).time).toBe(25);
    const copy = copyMacros(block, 0, 0, true);
    expect(() => pasteMacros(emptyBank(), copy, 1)).toThrow('fractions');
    const relaxed = pasteMacros(emptyBank(), copy, 1, false);
    expect(sequence(relaxed.next, 1).time).toBe(200);
    const old = pasteMacros(b, copy, 1, true, undefined, true);
    expect(sequence(old.next, 1, true).time).toBe(25);
    expect(() => pasteMacros(b, copyMacros(relaxed.next, 1, 1), 1, true, undefined, true)).toThrow('exact legacy');
    setLegacyCode(block, 7, 14);
    const exact = pasteMacros(emptyBank(), copyMacros(block, 0, 0, true), 2);
    expect(sequence(exact.next, 2).time).toBe(100);
    const back = pasteMacros(b, copyMacros(exact.next, 2, 2), 3, true, undefined, true);
    expect(sequence(back.next, 3, true).time).toBe(100);
  });
});

describe('Classic macro bank transfer', () => {
  it('only chooses legacy for identified 1.8–1.98.6 Classic profiles', () => {
    for (const word of [0x1808, 0x185f, 0x1986]) expect(legacyMacroProfile(classic(word))).toBe(true);
    expect(legacyMacroProfile(classic(0x1987))).toBe(false);
    expect(macroSupport(classic(0x1987))).toBe(true);
    expect(macroSupport(classic(0x1788))).toBe(false);
    expect(macroSupport(classic(0x181f))).toBe(false);
    expect(macroSupport(classic(0x1820))).toBe(true);
    expect(macroSupport(new Uint8Array([...classic(), ...classic()]))).toBe(false);
  });
  it('keeps pre-1.82 controllers offline without any macro commands', async () => {
    const s = await connectDemo(false, classic(0x1808)), t = s.transport as MockStick;
    const send = vi.spyOn(t, 'send');
    const draft = t.macros.slice();
    enableBank(draft, true, true);
    await expect(readMacros(s)).rejects.toThrow('earlier macro timings');
    await expect(writeMacros(s, t.macros, draft, () => {}, true)).rejects.toThrow('earlier macro timings');
    expect(send).not.toHaveBeenCalled();
  });
  it('compares two reads, protects reserved bits, verifies the write once, and stores the original with its format', async () => {
    const s = await connectDemo(false, classic());
    s.source = 'device';
    const t = s.transport as MockStick;
    t.macros.fill(0x41, 0x3b1, 0x3b8);
    t.macros.fill(0x42, 0x3fb);
    for (let i = 0; i < 8; i++) t.macros[0x3b8 + i] = i * 32 + 17;
    const send = vi.spyOn(t, 'send');
    const before = await readMacros(s);
    expect(send.mock.calls.filter(([frame]) => frame[1] === 0xc6)).toHaveLength(2);
    const next = emptyBank(true);
    enableBank(next, true, true);
    assignStep(next, 0, 0, 'button');
    setOptions(next, 0, 7, false);
    setLegacyCode(next, 7, 31);
    const { after, rows, preserved } = macroDifferences(before, next, true);
    expect(preserved).toHaveLength(7 + 7 + 5);
    expect(rows.map(r => r.label)).toEqual(['Enabled', 'Press / release', 'Timing set', 'Step 1']);
    expect(legacyTiming(after, 7)).toEqual({ press: 10, release: 990 });
    expect(after.slice(0x3b1, 0x3bf)).toEqual(before.slice(0x3b1, 0x3bf));
    expect(after.slice(0x3fb)).toEqual(before.slice(0x3fb));
    await expect(writeMacros(s, before, next, () => {})).rejects.toThrow('timing format');
    expect(t.macroWrites).toBe(0);
    expect(await writeMacros(s, before, next, () => {}, true)).toEqual(after);
    expect(t.macros).toEqual(after);
    expect(t.macroWrites).toBe(1);
    expect(t.writes).toBe(0);
    const [backup] = await listBanks();
    expect(backup.backup && backup.legacy).toBe(true);
    expect(backup.file).toEqual(before);
    const bad = after.slice();
    bad[0x3b0] = 0x8a;
    await expect(writeMacros(s, after, bad, () => {}, true)).rejects.toThrow('marker');
    expect(t.macroWrites).toBe(1);
  });
  it('rejects inconsistent reads even when both enable markers are valid', async () => {
    const s = await connectDemo(false, classic());
    const t = s.transport as MockStick, send = t.send.bind(t);
    t.send = async frame => { if (frame[1] === 0xc6) t.macros[0x3b8] ^= 1; await send(frame); };
    await expect(readMacros(s)).rejects.toThrow('between reads');
    expect(t.macroWrites).toBe(0);
  });
  it('keeps legacy metadata through controller recovery and portable library archives', async () => {
    const s = await connectDemo(false, classic());
    const data = emptyBank(true);
    const bytes = await createArchive({ profiles: new Map([[0, s.original]]), macros: data,
      name: 'Old stick', productId: 513, created: new Date().toISOString(), simulated: true, inventory: false });
    const backup = await readArchive(new Blob([bytes as BlobPart]));
    await importRecovery(backup);
    const [file] = (await listBanks()).filter(b => b.device === 'Old stick');
    expect(file.legacy).toBe(true);
    const items = portableItems([], [file]);
    const zip = await createLibraryZip(items);
    const restored = await readLibraryZip(new Blob([zip as BlobPart]));
    expect(restored.items[0].legacy).toBe(true);
    expect(restored.items[0].file).toEqual(data);
    expect(mergePlan([{ ...items[0], legacy: false }], items).items).toHaveLength(1);
  });
});
