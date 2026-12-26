import { describe, expect, it, vi } from 'vitest';
import { missingInventory, pairedBackup, pairBackupRefusal } from '../pairedBackup';
import { connectDemo, exclusive, type Session } from '../session';
import { readMetadata } from '../usbMetadata';
import { slotStatus } from './activeSlot';
import { loadBlockFile, withFixedCrc } from './block';
import { identifyPair } from './gladiatorPair';
import { readLibraryZip } from './libraryTransfer';
import type { MockStick } from './mock';

const all = { macros: true, allowUnknownSlots: false };
const idle = () => {};
async function setup(inventory = true) {
  const pair = { left: await connectDemo(false, undefined, 'left'), right: await connectDemo() };
  const left = pair.left.transport as MockStick, right = pair.right.transport as MockStick;
  if (inventory) {
    await readMetadata(pair.left, 'info');
    await readMetadata(pair.right, 'info');
  }
  return { pair, left, right };
}
describe('paired controller backup', () => {
  it('captures each side under one lock, preserves slot files and macros and skips local identifiers', async () => {
    const { pair, left, right } = await setup();
    const files = [left.flash, left.slots.get(2), right.flash, right.slots.get(2)];
    const task = pairedBackup(pair, all, idle);
    for (const s of [pair.left, pair.right]) await expect(exclusive(s, async () => {})).rejects.toThrow(/operation/);
    const { file, names, demo } = await task;
    expect(demo).toBe(true);
    const { items } = await readLibraryZip(new Blob([file as BlobPart]));
    expect(items.map(i => i.name)).toEqual(names);
    expect(names).toEqual(['Left', 'Right'].flatMap(hand => ['Slot 0', 'Slot 2', 'Macros'].map(
      category => 'Demo · ' + hand + ' Gladiator · ' + category)));
    expect(items.every(i => i.backup)).toBe(true);
    expect(items.filter(i => i.type === 'profile').map(i => loadBlockFile(i.file))).toEqual(files);
    expect(items.filter(i => i.type === 'macro').map(i => i.file)).toEqual([left.macros, right.macros]);
    expect(identifyPair(items.filter(i => i.name.endsWith('Slot 0')))?.left.block).toEqual(pair.left.original);
    for (const side of ['left', 'right'] as const) {
      const t = pair[side].transport as MockStick;
      expect(new TextDecoder().decode(file)).not.toContain(pair[side].unit);
      expect(t.commands.map(c => c.arg)).toEqual([0, 2, 0]);
      expect(t.slot + t.writes + t.macroWrites).toBe(0);
      expect(pair[side].slotPending).toBe(false);
    }
  });
  it('requires an explicit choice for missing inventories and skips unwanted macro reads', async () => {
    const { pair, left, right } = await setup(false);
    const first = vi.spyOn(left, 'send'), second = vi.spyOn(right, 'send');
    expect(missingInventory(pair.left)).toBe(true);
    await expect(pairedBackup(pair, all, idle)).rejects.toThrow(/inventories/);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    await readMetadata(pair.left, 'info');
    const { names } = await pairedBackup(pair, { macros: false, allowUnknownSlots: true }, idle);
    expect(names).toEqual(['Demo · Left Gladiator · Slot 0', 'Demo · Left Gladiator · Slot 2', 'Demo · Right Gladiator · Slot 0']);
    expect(right.commands).toEqual([{ name: 'profile', arg: 0 }]);
    expect([...first.mock.calls, ...second.mock.calls].some(([packet]) => packet[1] === 0xc6)).toBe(false);
  });
  it('refuses same-hand, duplicate, offline, interrupted, or unconfirmed sessions', async () => {
    const { pair } = await setup();
    expect(pairBackupRefusal(pair)).toBe('');
    expect(pairBackupRefusal({ ...pair, left: pair.right })).toContain('different');
    expect(pairBackupRefusal({ left: pair.right, right: pair.left })).toContain('grip');
    const held = (extra: Partial<Session>) => pairBackupRefusal({ ...pair, left: { ...pair.left, ...extra } });
    expect(held({ source: 'file' })).toContain('Connect');
    expect(held({ unit: undefined })).toContain('Reconnect');
    expect(held({ unit: pair.right.unit })).toContain('different');
    expect(held({ slotPending: true })).toContain('primary');
    expect(held({ calibrationPending: true })).toContain('Calibration');
    expect(held({ checked: undefined })).toContain('Check device');
    slotStatus(pair.right.transport).reported = 2;
    await expect(pairedBackup(pair, all, idle)).rejects.toThrow(/Right.*Slot 2/);
  });
  it('withholds the archive when either controller changes, including while reading its peer', async () => {
    const { pair, left, right } = await setup();
    right.flash[0x2e] ^= 1;
    right.flash = withFixedCrc(right.flash);
    await expect(pairedBackup(pair, all, idle)).rejects.toThrow(/Right.*configuration changed/);
    expect(left.commands).toEqual([]);
    right.flash = pair.right.original.slice();
    pair.right.checked = { how: 'check', at: new Date(), ok: true };
    await expect(pairedBackup(pair, all, step => {
      if (step.startsWith('Right · Reading the macro')) slotStatus(left).reported = 2;
    })).rejects.toThrow(/Slot 2/);
    expect(left.slot + right.slot + left.writes + right.writes).toBe(0);
  });
  it('restores the selector and identifies the side if a reported spare disappeared', async () => {
    const { pair, left, right } = await setup();
    left.slots.delete(2);
    await expect(pairedBackup(pair, all, idle)).rejects.toThrow(/Left.*no valid profile/);
    expect(left.slot).toBe(0);
    expect(right.commands).toEqual([]);
    expect(left.writes + right.writes).toBe(0);
  });
});
