import { describe, expect, it, vi } from 'vitest';
import { V20Peer } from '../../tests/v20Peer';
import { capabilities } from './metadata';
import { assignStep, emptyBank, enableBank } from './macros';
import { NgRead, type NgMacroBackup } from './v20Usb';

const info = capabilities({ values: { 12: 'V20', 15: 'MD-', 19: '#0185' }, version: 0x220c });
const idle = () => {};
async function setup() {
  const t = new V20Peer();
  const read = await NgRead.read(t, info, 0, idle);
  const before = await read.readMacros(t, info, idle);
  const draft = before.slice();
  assignStep(draft, 4, 2, 'button');
  enableBank(draft, true);
  const backup = vi.fn(async (_copy: Uint8Array, _key: string) => {});
  const write = (save: NgMacroBackup = backup) => read.writeMacros(t, info, before, draft, save, idle);
  return { t, read, before, draft, write, backup };
}

describe('V20 shared macro bank', () => {
  it('includes the shared bank on request without granting write access or changing the active profile', async () => {
    const t = new V20Peer();
    const read = await NgRead.read(t, info, 0, idle);
    const { copies, macros, unit } = await read.backupWithMacros(t, info, idle);
    expect(copies.map(c => c.slot)).toEqual([0, 2, 7]);
    expect(macros).toEqual(emptyBank());
    expect(unit).not.toBe(await read.gameKey());
    expect(t.bankReads).toBe(2);
    expect(t.activations).toEqual([]);
    expect(t.slot).toBe(0);
    expect(read.attempted).toBe(false);
    const draft = macros.slice(); enableBank(draft, true);
    await expect(read.writeMacros(t, info, macros, draft, async () => {}, idle)).rejects.toThrow(/before writing/);
    await read.backupAll(t, info, idle);
    expect(t.bankReads).toBe(2);
    expect(t.bankWrites).toBe(0);
    expect(t.sentFrames).toBe(0);
  });

  it.each(['bank', 'unit', 'slot', 'profile'] as const)('stops a combined backup on %s drift', async cause => {
    const t = new V20Peer();
    const read = await NgRead.read(t, info, 0, idle);
    t.bankCallback = () => {
      if (cause === 'bank') t.bank[45]++;
      if (cause === 'unit' && t.bankReads === 2) t.unit[2]++;
      if (cause === 'slot') t.running = 2;
      if (cause === 'profile') t.records.get(9216)![98]++;
    };
    await expect(read.backupWithMacros(t, info, idle)).rejects.toThrow(/differed|different|Slot 2|changed/);
    expect(read.attempted).toBe(false);
    expect(t.bankWrites).toBe(0);
    expect(t.sentFrames).toBe(0);
    expect(t.slot).toBe(0);
  });

  it('uses plain C6/87 transfers, a separate identity for backup retention and exact readback', async () => {
    const { t, read, before, draft, write, backup } = await setup();
    expect(t.bankReads).toBe(2);
    expect(before).toEqual(emptyBank());
    const expected = draft.slice();
    draft[1019] = 0; draft[1022] = 23; // reserved bytes belong to the device
    const result = await write(async (copy, key) => {
      expect(t.bankWrites).toBe(0);
      expect(copy).toEqual(before);
      expect(key).toMatch(/^v20:[a-f0-9]{64}$/);
      expect(key).not.toBe(await read.gameKey());
      await expect(read.readMacros(t, info, idle)).rejects.toThrow(/Read the controller again/);
      await backup(copy, key);
      draft[0] = copy[0] = 0; // no borrowed references
    });
    expect(backup).toHaveBeenCalledTimes(1);
    expect(result).toEqual(expected);
    expect(t.bank).toEqual(expected);
    expect(t.bankWrites).toBe(1);
    expect(t.bankReads).toBe(5);
    expect(t.writes).toEqual([]);
    expect(t.restarts).toBe(0);
    expect(read.attempted).toBe(false);
    await expect(write()).rejects.toThrow(/before writing/);
    expect(await read.readMacros(t, info, idle)).toEqual(expected);
  });
  it('requires the primary and identified single-device mode with a modern timing layout', async () => {
    const t = new V20Peer();
    const reject = async (metadata: typeof info, slot: number, issue: RegExp) => {
      const read = await NgRead.read(t, metadata, slot, idle);
      await expect(read.readMacros(t, metadata, idle)).rejects.toThrow(issue);
      await expect(read.backupWithMacros(t, metadata, idle)).rejects.toThrow(issue);
    };
    await reject(info, 2, /slot 0/);
    await reject({ ...info, multiDevice: undefined }, 0, /single-device/);
    t.running = 2;
    await reject(info, 0, /Slot 2 is active/);
    t.running = 0;
    await reject({ ...info, version: 0x220d }, 0, /revision/);
    t.records.get(0)!.set([0x88, 0x19], 6);
    await reject({ ...info, version: 0x1988 }, 0, /timing/);
    expect(t.bankReads).toBe(0);
    expect(t.bankWrites).toBe(0);
  });
  it('rejects unstable or invalid reads and drops earlier approval', async () => {
    const { t, read, write } = await setup();
    t.bankCallback = () => { t.bank[1] ^= 1; };
    await expect(read.readMacros(t, info, idle)).rejects.toThrow(/differed/);
    await expect(write()).rejects.toThrow(/before writing/);
    t.bankCallback = undefined;
    t.bank[1020] = 7;
    await expect(read.readMacros(t, info, idle)).rejects.toThrow(/marker/);
    expect(t.bankWrites).toBe(0);
  });
  it('rejects substituted baselines, invalid drafts and circular calls before backup', async () => {
    const { t, before, draft, write, backup } = await setup();
    before[0] = 1;
    await expect(write()).rejects.toThrow(/before writing/);
    before[0] = 255;
    draft.set(before);
    await expect(write()).rejects.toThrow(/No macro/);
    draft.set([0x76, 0], 0);
    await expect(write()).rejects.toThrow(/Circular/);
    draft[944] = 0xa5; draft[1020] = 0x1;
    await expect(write()).rejects.toThrow(/older macro/);
    expect(backup).not.toHaveBeenCalled();
    expect(t.bankWrites).toBe(0);
  });
  it.each(['failed backup', 'profile', 'bank', 'unit', 'slot'] as const)('aborts before sending after %s drift', async cause => {
    const { t, read, write } = await setup();
    const attempt = write(async () => {
      if (cause === 'failed backup') throw new Error('No backup');
      if (cause === 'profile') t.records.get(9216)![105]++;
      if (cause === 'bank') t.bank[4]++;
      if (cause === 'unit') t.unit[0]++;
      if (cause === 'slot') t.running = 2;
    });
    await expect(attempt).rejects.toThrow(/backup|changed|different|Slot 2/);
    expect(t.slot).toBe(0);
    expect(t.bankWrites).toBe(0);
    expect(t.sentFrames).toBe(0);
    expect(read.attempted).toBe(false);
  });
  it.each(['partial', 'mismatch'] as const)('consumes this session after %s delivery', async cause => {
    const { t, read, write, backup } = await setup();
    if (cause === 'partial') t.refuseFrame = 2;
    else t.bankMismatch = true;
    await expect(write()).rejects.toThrow(/Unverified macro write/);
    expect(backup).toHaveBeenCalledTimes(1);
    expect(read.attempted).toBe(true);
    expect(read.canRestart).toBe(false);
    expect(read.canCompare).toBe(false);
    await expect(read.readMacros(t, info, idle)).rejects.toThrow(/Read the controller again/);
    await expect(write()).rejects.toThrow(/Read the controller again/);
    expect(t.writes).toEqual([]);
  });
});
