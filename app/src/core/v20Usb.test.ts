import { describe, expect, it } from 'vitest';
import { V20Peer } from '../../tests/v20Peer';
import { capabilities } from './metadata';
import { ngWritePlan } from './v20Areas';
import { NgRead, type NgBackup } from './v20Usb';

const info = capabilities({ values: { 8: 'NJoy32', 12: 'V20', 19: '#0185' }, version: 0x220c });
const ignore = () => {};
const ok: NgBackup = async () => {};
async function setup(slot = 2) {
  const t = new V20Peer();
  const read = await NgRead.read(t, info, slot, ignore);
  const draft = read.original;
  draft[3072 + 419] = 123;
  const write = (backup = ok) => read.write(t, info, draft, backup, ignore);
  return { t, read, draft, write };
}

describe('V20 EEPROM transfers', () => {
  it.each([0, 2, 7])('writes only the edited profile in slot %i, with status, exact readback and selector cleanup', async slot => {
    const { t, read, draft, write } = await setup(slot);
    const at = (1 + slot) * 3072;
    const expected = draft.slice();
    const original = read.original;
    read.original[0] ^= 1;
    expect(ngWritePlan(original, draft)).toEqual({ global: 0, profile: 1 });
    await write(async copies => {
      expect(copies).toEqual([{ slot, data: original }]);
      expect(t.writes).toEqual([]);
      copies[0].data[0] ^= 1;
      draft[3072 + 419] = 0;
      await expect(write()).rejects.toThrow(/another write/);
    });
    expect(t.writes).toEqual([at]);
    expect(t.sentFrames).toBe(25);
    expect(t.records.get(at)).toEqual(expected.slice(3072));
    expect(t.reads).toEqual([0, at, 0, at, 0, at, 0, at]);
    expect(t.slot).toBe(0);
    expect(read.attempted).toBe(true);
    await expect(write()).rejects.toThrow(/another write/);
  });

  it.each([false, true])('backs up all occupied slots for a shared change, profile edited = %s', async profile => {
    const { t, read, draft, write } = await setup();
    if (!profile) draft.set(read.original);
    draft[29] = 104;
    expect(ngWritePlan(read.original, draft)).toEqual({ global: 1, profile: +profile });
    const initial = t.records.get(0)!.slice();
    await write(async copies => {
      expect(copies.map(c => c.slot)).toEqual([0, 2, 7]);
      for (const { data, slot } of copies) {
        expect(data.slice(0, 3072)).toEqual(initial);
        expect(data.slice(3072)).toEqual(t.records.get((slot + 1) * 3072));
      }
    });
    expect(t.writes).toEqual(profile ? [0, 9216] : [0]);
    expect(t.records.get(0)).toEqual(draft.slice(0, 3072));
    expect(t.records.get(9216)).toEqual(draft.slice(3072));
    expect(t.slot).toBe(0);
  });

  it('refuses a missing identity, uncertain USB capabilities and a changed profile inventory', async () => {
    const { t, read, draft } = await setup();
    for (const delta of [{ generation: 'XT2' }, { slots: 1 }, { version: 0x220d }, { platform: 'Changed' },
      { multiDevice: true }, { profiles: ['New'] }])
      await expect(read.write(t, { ...info, ...delta }, draft, ok, ignore)).rejects.toThrow(/USB details/);
    for (const delta of [{ slots: undefined }, { version: 0 }, { generation: 'V200' }, { multiDevice: true }]) {
      const disabled = await NgRead.read(t, { ...info, ...delta }, 0, ignore);
      expect(disabled.refusal).toBeTruthy();
      await expect(disabled.write(t, info, draft, ok, ignore)).rejects.toThrow(disabled.refusal);
    }
    t.unit.fill(255);
    expect((await NgRead.read(t, info, 0, ignore)).refusal).toMatch(/identifier/);
    expect(t.sentFrames).toBe(0);
  });

  it('sends nothing for an unchanged draft, altered metadata, reserved storage or a partial file', async () => {
    const { t, read } = await setup();
    const original = read.original;
    await expect(read.write(t, info, original, ok, ignore)).rejects.toThrow(/no V20 changes/);
    for (const i of [0, 4, 10, 99, 2054, 3072, 3084, 3072 + 700, 3072 + 912, 6143]) {
      const b = original.slice();
      b[i] ^= 16;
      await expect(read.write(t, info, b, ok, ignore)).rejects.toThrow(/protected/);
    }
    await expect(read.write(t, info, original.slice(0, 4096), ok, ignore)).rejects.toThrow(/records/);
    expect(t.sentFrames).toBe(0);
  });

  it('aborts before writing for device swaps, stale data, damaged reads or a backup failure', async () => {
    const { t, read, write } = await setup();
    t.unit[0] ^= 1;
    await expect(write()).rejects.toThrow(/different controller/);
    t.unit[0] ^= 1;
    t.corrupt = true;
    await expect(write()).rejects.toThrow(/CRC-16/);
    t.corrupt = false;
    await expect(write(async () => { throw new Error('No backup space'); })).rejects.toThrow(/backup space/);
    await expect(write(async () => { t.unit[1]++; })).rejects.toThrow(/different controller/);
    t.unit[1]--;
    await expect(write(async () => { t.records.get(9216)![33]++; })).rejects.toThrow(/changed/);
    t.records.get(0)![51]++;
    await expect(write()).rejects.toThrow(/changed/);
    expect(t.sentFrames).toBe(0);
    expect(read.attempted).toBe(false);
    expect(t.slot).toBe(0);
  });

  it.each([0x33dead33, 0x11a55a11, 0x22222222, 0x33a55a33, 0xcafefeed])('stops on first status %i even with a second change pending', async code => {
    const { t, draft, write } = await setup();
    draft[29] = 80;
    t.status.push(code);
    await expect(write()).rejects.toThrow(/incomplete.*Controller status/);
    expect(t.writes).toEqual([0]);
    expect(t.slot).toBe(0);
    await expect(write()).rejects.toThrow(/another write/);
  });

  it('reports a partial write, invalid status and readback mismatch without retrying', async () => {
    const { t, draft, write } = await setup();
    draft[29] = 80;
    t.status.push(0x0088a55a, 0x31dead31);
    await expect(write()).rejects.toThrow(/incomplete.*flash erase/);
    expect(t.records.get(0)![29]).toBe(80);
    expect(t.records.get(9216)![419]).toBe(0);
    expect(t.writes).toEqual([0, 9216]);
    const short = await setup();
    short.t.shortStatus = true;
    await expect(short.write()).rejects.toThrow(/incomplete.*Incomplete HID/);
    const damaged = await setup();
    damaged.t.badReadback = true;
    await expect(damaged.write()).rejects.toThrow(/readback/);
    expect(damaged.t.slot).toBe(0);
    await expect(damaged.write()).rejects.toThrow(/another write/);
  });

  it('does not inject a selector into an interrupted payload', async () => {
    const { t, write } = await setup();
    t.refuseFrame = 10;
    await expect(write()).rejects.toThrow(/incomplete.*Interrupted/);
    expect(t.sentFrames).toBe(11);
    expect(t.slot).toBe(2);
    await expect(write()).rejects.toThrow(/another write/);
    expect(t.writes).toEqual([]);
  });
});

describe('V20 Get UNITS', () => {
  it('reads the opt-in inventory after restoring slot zero with no transfer or restart', async () => {
    const t = new V20Peer();
    t.inventory.set([0xff, 1, 2], 0);
    t.inventory.set([2, 0x43, 0], 8);
    t.inventory.set([3, 0x8f, 7], 77);
    const initial = await NgRead.read(t, info, 2, ignore);
    expect(initial.inventory).toBeUndefined();
    expect(t.inventoryReads).toBe(0);
    const read = await NgRead.read(t, info, 2, ignore, true);
    expect(read.inventory).toMatchObject([
      { index: 0, type: 2, axes: 1, buttons: 3, encoders: 0 },
      { index: 23, type: 3, axes: 6, buttons: 15, encoders: 3 },
    ]);
    expect(read.original).toEqual(initial.original);
    expect(t.selected).toEqual([2, 0, 2, 0]);
    expect(t.inventoryReads).toBe(1);
    expect(t.writes).toEqual([]);
  });

  it('rejects a corrupt inventory, leaves the primary selected and permits a new read without it', async () => {
    const t = new V20Peer();
    t.corruptInventory = true;
    await expect(NgRead.read(t, info, 7, ignore, true)).rejects.toThrow(/Unit inventory failed.*CRC-16/);
    expect(t.slot).toBe(0);
    expect(t.writes).toEqual([]);
    await expect(NgRead.read(t, info, 0, ignore)).resolves.toBeInstanceOf(NgRead);
    expect(t.inventoryReads).toBe(1);
  });
});

describe('independent V20 all-slot backups', () => {
  it('checks every profile twice and permits a later edit without carrying backup mutations into it', async () => {
    const { t, read, write } = await setup();
    const initial = read.original;
    const started = read.backupAll(t, info, ignore);
    await expect(read.backupAll(t, info, ignore)).rejects.toThrow(/another write or backup/);
    await expect(write()).rejects.toThrow(/another write/);
    const all = await started;
    expect(all.map(p => p.slot)).toEqual([0, 2, 7]);
    expect(t.reads).toEqual([0, 9216, 0, 9216, 0, 3072, 0, 24576, 0, 3072, 0, 9216, 0, 24576]);
    expect(t.slot).toBe(0);
    expect(t.sentFrames).toBe(0);
    expect(read.attempted).toBe(false);
    all[1].data.fill(255);
    expect(read.original).toEqual(initial);
    await write();
    await expect(read.backupAll(t, info, ignore)).rejects.toThrow(/another write or backup/);
  });

  it('stops before writing shared settings if a different slot drifts during the backup', async () => {
    const { t, read, draft, write } = await setup();
    draft[29] = 100;
    await expect(write(async copies => {
      copies.find(c => c.slot === 7)!.data[3105]++;
      t.records.get(24576)![33]++;
    })).rejects.toThrow(/slot 7 changed/);
    expect(read.attempted).toBe(false);
    expect(t.slot).toBe(0);
    expect(t.sentFrames).toBe(0);
  });

  it('refuses stale slots, changed USB details, swapped controllers and bad transport checksums', async () => {
    const { t, read } = await setup();
    await expect(read.backupAll(t, { ...info, slots: 1 }, ignore)).rejects.toThrow(/USB details/);
    t.unit[3]++;
    await expect(read.backupAll(t, info, ignore)).rejects.toThrow(/different controller/);
    t.unit[3]--;
    t.corrupt = true;
    await expect(read.backupAll(t, info, ignore)).rejects.toThrow(/CRC-16/);
    t.corrupt = false;
    await expect(read.backupAll(t, info, message => {
      if (message === 'Verifying slot 0 · Reading profile 0…') t.records.get(3072)![24]++;
    })).rejects.toThrow(/slot 0 changed/);
    t.records.get(9216)![33]++;
    await expect(read.backupAll(t, info, ignore)).rejects.toThrow(/profile changed/);
    expect(t.sentFrames).toBe(0);
    expect(t.slot).toBe(0);
  });

  it('can back up a mismatched stored revision, but declines to write before sending anything', async () => {
    const t = new V20Peer();
    t.records.get(0)![6]--;
    const read = await NgRead.read(t, info, 2, ignore);
    expect(read.writeRefusal).toMatch(/stored revision/);
    expect(await read.backupAll(t, info, ignore)).toHaveLength(3);
    const draft = read.original;
    draft[29] = 100;
    const before = t.selected.slice();
    await expect(read.write(t, info, draft, ok, ignore)).rejects.toThrow(/stored revision/);
    expect(t.selected).toEqual(before);
    expect(t.sentFrames).toBe(0);
  });
});
