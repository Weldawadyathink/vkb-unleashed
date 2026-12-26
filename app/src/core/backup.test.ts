import 'fake-indexeddb/auto';
import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { connectDemo, exclusive, preflight, sameConfig } from '../session';
import { calibrate, maintenance } from '../maintenance';
import { readMetadata } from '../usbMetadata';
import { knownSlots, prepareRecovery } from '../recovery';
import { createArchive, readArchive, type ControllerBackup } from './backup';
import { loadBlockFile, withFixedCrc } from './block';
import { importRecovery, listBanks, listProfiles } from './library';
import { demoBlock, MockStick } from './mock';
import { emptyBank, sameBank } from './macros';

const noop = () => {};
const blob = (bytes: Uint8Array) => new Blob([bytes as BlobPart]);
const original = (): ControllerBackup => {
  const profiles = new Map<number, Uint8Array>();
  for (let i = 0; i < 8; i++) {
    const d = demoBlock(); d[0x30f] = i;
    profiles.set(i, withFixedCrc(d));
  }
  return { name: 'Controller 🎮', created: new Date().toISOString(), productId: 0x0200, inventory: true,
    simulated: true, profiles, macros: emptyBank() };
};

describe('portable controller archives', () => {
  it('preserves all eight profiles and bank in standalone vendor-compatible files', async () => {
    const before = original();
    const bytes = await createArchive(before);
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toHaveLength(10);
    for (const [n, b] of before.profiles)
      expect(sameConfig(loadBlockFile(files['slot-' + n + '.cfg']), b)).toBe(true);
    expect(sameBank(files['macros.mcr'], before.macros!)).toBe(true);
    const after = await readArchive(blob(bytes));
    expect(after.name).toBe(before.name);
    expect(after.profiles.size).toBe(8);
    expect(after.inventory).toBe(true);
    expect(after.created).toBe(before.created);
    expect(sameBank(after.macros!, before.macros!)).toBe(true);
    await importRecovery(after);
    const saved = await listProfiles();
    expect(saved).toHaveLength(8);
    expect(saved.every(p => !p.verified && !p.unit && p.kind === 'profile')).toBe(true);
    const banks = await listBanks();
    expect(banks).toHaveLength(1);
    expect(banks[0].unit).toBeUndefined();
    expect(sameBank(banks[0].file, before.macros!)).toBe(true);
  });

  it('allows a basic profile-only ZIP but rejects corrupt slots and mismatched models', async () => {
    const input = original();
    const simple = { ...input, inventory: false, profiles: new Map([[0, demoBlock()]]), macros: undefined };
    const out = await readArchive(blob(await createArchive(simple)));
    expect(out.profiles.size).toBe(1);
    expect(out.macros).toBeUndefined();
    input.profiles.get(4)![20]++;
    await expect(createArchive(input)).rejects.toThrow(/checksum/);
    input.profiles.get(4)![2]++;
    await expect(createArchive(input)).rejects.toThrow(/model/);
    simple.profiles.clear();
    await expect(createArchive(simple)).rejects.toThrow(/primary/);
  });

  it('checks lengths before reading, constrains members, and verifies individual payloads', async () => {
    const arrayBuffer = vi.fn();
    await expect(readArchive({ size: 50000, arrayBuffer } as unknown as Blob)).rejects.toThrow(/48 KiB/);
    expect(arrayBuffer).not.toHaveBeenCalled();
    const files = unzipSync(await createArchive(original()));
    const repack = () => blob(zipSync(files, { level: 0 }));
    files['notes.txt'] = new Uint8Array(20);
    await expect(readArchive(repack())).rejects.toThrow(/unmodified/);
    delete files['notes.txt'];
    files['macros.mcr'][3] ^= 1;
    await expect(readArchive(repack())).rejects.toThrow(/checksum mismatch/);
    delete files['macros.mcr'];
    await expect(readArchive(repack())).rejects.toThrow(/format/);
    delete files['slot-0.cfg'];
    await expect(readArchive(repack())).rejects.toThrow(/primary/);
  });
});

describe('reset with backup', () => {
  it('does not send an empty, unavailable, unverified or out-of-range mask', async () => {
    const s = await connectDemo();
    const t = s.transport as MockStick;
    await expect(maintenance(s, 'defaults', noop, undefined, { slots: 1 })).rejects.toThrow(/populated/);
    await readMetadata(s, 'info');
    expect(knownSlots(s)).toBe(5);
    for (const slots of [0, 2, -1, 8, 256, NaN, 0.5])
      await expect(maintenance(s, 'defaults', noop, undefined, { slots })).rejects.toThrow(/populated/);
    expect(t.commands).toEqual([]);
  });

  it('does not select additional profiles without a verified generation and a primary slot', async () => {
    const s = await connectDemo();
    const t = s.transport as MockStick;
    await readMetadata(s, 'info');
    const info = s.capability!;
    for (const partial of [{ generation: '' }, { slots: 4 }]) {
      s.capability = { ...info, ...partial };
      expect(knownSlots(s)).toBeUndefined();
      await expect(maintenance(s, 'defaults', noop)).rejects.toThrow(/without a verified XT2 inventory/);
    }
    expect(t.commands).toEqual([]);
    expect(t.writes).toBe(0);
  });

  it.each(['defaults', 'discover', 'scan', 'calibration', 'archive'] as const)(
    'stops %s if an unreported spare hides changed primary settings', async task => {
      const s = await connectDemo(), t = s.transport as MockStick;
      t.slots.set(2, s.original.slice());
      t.slot = 2;
      t.flash[0x60] ^= 1;
      t.flash = withFixedCrc(t.flash);
      const operation = task === 'archive' ? exclusive(s, async () => prepareRecovery(s, await preflight(s), 'Test', noop)) :
        task === 'calibration' ? calibrate(s, { mask: 1, device: 1 }, async () => 'finish', noop) :
        maintenance(s, task, noop);
      await expect(operation).rejects.toThrow(/primary profile differs/);
      expect(t.commands).toEqual([{ name: 'profile', arg: 0 }]);
      expect(s.slotPending).toBe(true);
      expect(s.calibrationPending).toBeFalsy();
      expect(t.writes).toBe(0);
      expect(t.slots.get(2)).toEqual(s.original);
    });

  it('reopens the archive, backs up known slots and macros and leaves the primary selected', async () => {
    const s = await connectDemo();
    const t = s.transport as MockStick;
    await readMetadata(s, 'info');
    const backup = await exclusive(s, async () => prepareRecovery(s, await preflight(s), 'Test', noop));
    expect([...backup.profiles.keys()]).toEqual([0, 2]);
    expect(sameBank(backup.macros!, t.macros)).toBe(true);
    expect(t.commands.map(c => c.arg)).toEqual([0, 2, 0]);
    expect(t.slot).toBe(0);
    expect(t.writes).toBe(0);
  });

  it('aborts before sending a destructive command if a known slot disappeared', async () => {
    const s = await connectDemo();
    const t = s.transport as MockStick;
    await readMetadata(s, 'info');
    t.slots.delete(2);
    await expect(maintenance(s, 'defaults', noop)).rejects.toThrow(/valid profile/);
    expect(t.commands.some(c => c.name === 'defaults')).toBe(false);
    expect(t.slot).toBe(0);
  });

  it('captures the confirmed mask and preserves the primary during a selective reset', async () => {
    const s = await connectDemo();
    const t = s.transport as MockStick;
    await readMetadata(s, 'info');
    const selection = { slots: 4 };
    const operation = maintenance(s, 'defaults', noop, undefined, selection);
    selection.slots = 0;
    const result = await operation;
    expect(result.changed).toBe(false);
    expect(t.commands.at(-1)).toEqual({ name: 'defaults', arg: 4 });
    expect(t.slots.size).toBe(0);
    expect(sameConfig(t.flash, s.original)).toBe(true);
  });
});
