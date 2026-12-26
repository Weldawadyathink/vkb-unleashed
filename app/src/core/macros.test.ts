import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { readMacroFile, readMacros, writeMacros } from '../macroTransfer';
import { connectDemo, exclusive } from '../session';
import { deleteBank, listBanks, saveBank } from './library';
import {
  affectedRows, assignStep, columns, convertOldTimes, editGroup, emptyBank, enableBank, enabled, hasLegacyMarker,
  isUsed, macroOptions, macroProblems, sequence, setOptions, stepAt, stepFields, stepInfo, timing, timingFields, validateBank,
} from './macros';
import { slotStatus } from './activeSlot';
import { demoBlock, MockStick } from './mock';
import { outputLabels, shortcutAt, type Output } from './outputs';
import { checkValues, field } from './testFields';

describe('VKB macro file', () => {
  it('addresses 118 rows and eight timing sets without trampling the adjacent records', () => {
    const b = emptyBank();
    expect(b).toHaveLength(1024);
    expect(stepAt(117, 3)).toBe(0x3ae);
    expect(() => stepAt(118, 0)).toThrow();
    expect(() => stepAt(0, 4)).toThrow();
    expect(() => setOptions(b, 117, 0, true)).toThrow();
    setOptions(b, 116, 5, true); setOptions(b, 117, 3, false);
    expect(b[0x3fa]).toBe(0xc2);
    expect(b[0x3fb]).toBe(255);
    expect(macroOptions(b, 116)).toEqual({ set: 5, next: true });
    expect(macroOptions(b, 117)).toEqual({ set: 3, next: false });
    for (let i = 0; i < 8; i++) checkValues(b, timingFields(i));
    const f = timingFields(7);
    field(f, 'Press (ms)').write(b, 1250);
    field(f, 'Release (ms)').write(b, 0);
    field(f, 'Press ×10').write(b, 1);
    expect(timing(b, 7)).toEqual({ press: 12500, release: 0 });
    expect([...b.slice(0x3be, 0x3c1)]).toEqual([125, 128, 255]);
    enableBank(b, true); expect(b[0x3fc]).toBe(0xa5); expect(enabled(b)).toBe(true);
  });
  it('shares logical output encodings and keeps the macro-only delay literal', () => {
    const b = emptyBank(), p = demoBlock();
    for (const type of Object.keys(outputLabels) as Output[]) {
      assignStep(b, 117, 3, type);
      expect(stepInfo(b, 117, 3).kind).toBe(type);
      checkValues(b, stepFields(b, 117, 3, p));
    }
    assignStep(b, 117, 3, 'void');
    const fields = stepFields(b, 117, 3, p);
    field(fields, 'Delay (ms)').write(b, 60); field(fields, 'Delay ×10').write(b, 1);
    expect([...b.slice(0x3ae, 0x3b0)]).toEqual([124, 134]);
    expect(stepInfo(b, 117, 3).duration).toBe(600);
    shortcutAt(b, 0, 4, 3, false);
    expect([...b.slice(0, 2)]).toEqual([3, 2]);
    expect(stepInfo(b, 0, 0).label).toContain('Ctrl');
  });
  it('converts legacy time sets on request and keeps the original actions', () => {
    const b = emptyBank();
    b[0x3b0] = 0xa5; b[0x3b8] = ~((5 << 2) | 2);
    expect(hasLegacyMarker(b)).toBe(true);
    assignStep(b, 1, 1, 'media');
    convertOldTimes(b);
    expect(timing(b, 0)).toEqual({ press: 120, release: 120 });
    expect(enabled(b)).toBe(false);
    expect(stepInfo(b, 1, 1).kind).toBe('media');
  });
  it('previews a chain and reports cycles even in a different row', () => {
    const b = emptyBank();
    assignStep(b, 0, 0, 'key'); assignStep(b, 0, 3, 'macro');
    assignStep(b, 1, 0, 'button'); setOptions(b, 1, 1, true);
    assignStep(b, 2, 0, 'void');
    expect(sequence(b, 0)).toMatchObject({ time: 600, stopped: '' });
    expect(sequence(b, 0).actions.map(a => a.row)).toEqual([0, 1, 2]);
    expect(macroProblems(b, demoBlock()).errors).toEqual([]);
    assignStep(b, 2, 1, 'macro'); b[stepAt(2, 1) + 1] = 0;
    expect(macroProblems(b, demoBlock()).errors.join()).toMatch(/Circular/);
    expect(sequence(b, 0).stopped).toMatch(/Circular/);
    b[stepAt(2, 1) + 1] = 118;
    expect(macroProblems(b, demoBlock()).errors.join()).toMatch(/invalid macro/);
  });
  it('copies or moves overlapping groups and limits fill and clear to the selected columns', () => {
    const b = emptyBank();
    assignStep(b, 0, 0, 'audio'); setOptions(b, 0, 5, true); assignStep(b, 1, 0, 'mouse');
    editGroup(b, { kind: 'move', first: 0, last: 1, destination: 1 });
    expect(isUsed(b, 0)).toBe(false);
    expect(stepInfo(b, 2, 0).kind).toBe('mouse');
    expect(macroOptions(b, 1)).toEqual({ set: 5, next: true });
    editGroup(b, { kind: 'fill', first: 1, last: 5, selected: [1, 2], step: 2, col: 0 });
    expect(stepInfo(b, 1, 0).kind).toBe('audio');
    expect(stepInfo(b, 5, 1).kind).toBe('mouse');
    editGroup(b, { kind: 'clear', first: 1, last: 4, selected: columns });
    expect(affectedRows(emptyBank(), b)).toEqual([5]);
    expect(() => editGroup(b, { kind: 'copy', first: 1, last: 3, destination: 116 })).toThrow();
    expect(affectedRows(emptyBank(), b)).toEqual([5]);
  });
  it('bounds imported files before allocation and rejects unrelated bytes', async () => {
    const arrayBuffer = vi.fn();
    await expect(readMacroFile({ size: 4096, arrayBuffer } as unknown as Blob)).rejects.toThrow('1,024');
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(() => validateBank(new Uint8Array(1024))).toThrow('marker');
    const b = emptyBank(); b[1022] = 98;
    await expect(readMacroFile(new Blob([b]))).resolves.toEqual(b);
  });
});

describe('macro device transactions', () => {
  it('rechecks the active profile after reading the bank and before sending the first frame', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const before = await readMacros(s), next = before.slice();
    enableBank(next, true);
    await expect(writeMacros(s, before, next, text => {
      if (text.startsWith('Writing')) slotStatus(t).reported = 2;
    })).rejects.toThrow(/Slot 2 is active/);
    expect(t.macroWrites).toBe(0);
  });

  it('refreshes the original bank after a backup and leaves reserved bytes on the device', async () => {
    const session = await connectDemo();
    session.source = 'device';
    const t = session.transport as MockStick;
    const before = await readMacros(session), next = before.slice();
    next[1019] = 1; next[1022] = 17;
    await expect(writeMacros(session, before, next, () => {})).rejects.toThrow('No macro changes');
    enableBank(next, true);
    await expect(writeMacros(session, before, next, label => {
      if (label.includes('after backup')) t.macros[3] ^= 1;
    })).rejects.toThrow('changed during the backup');
    expect(t.macroWrites).toBe(0);
    t.macros[3] ^= 1;
    const actual = await writeMacros(session, before, next, () => {});
    expect(actual[1020]).toBe(0xa5);
    expect(actual[1019]).toBe(before[1019]);
    expect(actual[1022]).toBe(before[1022]);
    expect(t.macroWrites).toBe(1);
  });
  it('uses C6 and 87, verifies the exact bank and keeps a recoverable copy without writing the profile', async () => {
    const session = await connectDemo();
    session.source = 'device';
    const stick = session.transport as MockStick;
    const send = vi.spyOn(stick, 'send');
    const before = await readMacros(session), after = before.slice();
    enableBank(after, true); assignStep(after, 0, 0, 'button');
    const verified = await writeMacros(session, before, after, () => {});
    expect(verified).toEqual(after);
    expect(stick.macroWrites).toBe(1);
    expect(stick.writes).toBe(0); expect(stick.flash).toEqual(session.original);
    const commands = send.mock.calls.map(([msg]) => msg[0] === 0xa5 ? msg[1] : -1);
    const start = commands.indexOf(0x87);
    expect(start).toBeGreaterThan(0);
    expect(commands.slice(start + 9)).toEqual([0xc6]);
    const backup = (await listBanks())[0];
    expect(backup.backup).toBe(true); expect(backup.file).toEqual(before);
    await deleteBank(backup.id);
    const saved = await saveBank(session, verified, 'Flight');
    expect(saved.file).toEqual(after); expect(saved.backup).toBe(false);
  });
  it('refuses unsupported firmware, stale reads, mixed identities, concurrent work and invalid chains', async () => {
    const session = await connectDemo();
    const t = session.transport as MockStick;
    const before = await readMacros(session), next = before.slice();
    assignStep(next, 0, 0, 'macro');
    next[1] = 0;
    const attempt = () => writeMacros(session, before, next, () => {});
    await expect(attempt()).rejects.toThrow('Circular');
    next[1] = 1;
    await exclusive(session, async () => { await expect(attempt()).rejects.toThrow('Another operation'); });
    t.macros[100] ^= 8;
    await expect(attempt()).rejects.toThrow('changed');
    t.token[0] ^= 1;
    await expect(attempt()).rejects.toThrow('different physical controller');
    session.original[9] = 0x17;
    await expect(attempt()).rejects.toThrow('earlier macro timings');
    expect(t.macroWrites).toBe(0);
  });
  it('detects an ignored write without retrying a second write', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const before = await readMacros(s), next = before.slice();
    assignStep(next, 50, 2, 'hat');
    const send = t.send.bind(t);
    t.send = async bytes => { await send(bytes); if (t.macroWrites) t.macros.set(before); };
    await expect(writeMacros(s, before, next, () => {})).rejects.toThrow('read back differently');
    expect(t.macroWrites).toBe(1);
  });
});

it('checks system command bounds offline and warns about hidden outputs only with a profile', () => {
  const bank = emptyBank(), profile = demoBlock();
  profile[0x17] = 0; profile[0x2a] = 0; profile[0x1d] = 0; profile[0x1e] = 0;
  assignStep(bank, 0, 0, 'system');
  assignStep(bank, 0, 1, 'mouse');
  assignStep(bank, 0, 2, 'button');
  assignStep(bank, 0, 3, 'hat');
  bank[1] = 220;
  expect(macroProblems(bank).errors).toEqual([expect.stringContaining('unrecognized system command')]);
  bank[1] = 0;
  const offline = macroProblems(bank), complete = macroProblems(bank, profile);
  expect(offline.errors).toEqual([]);
  expect(offline.warnings).toEqual([expect.stringContaining('interrupt')]);
  for (const part of ['hat', 'system controls', 'mouse', 'reported count'])
    expect(complete.warnings).toContainEqual(expect.stringContaining(part));
});
