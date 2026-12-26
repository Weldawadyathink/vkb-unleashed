import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyToStick, checkStick, connectDemo, preflight, sameConfig } from '../session';
import { knownSlots, readSlot, slotWriteRefusal, switchRefusal, writeSlot } from '../slots';
import { readMetadata } from '../usbMetadata';
import { loadBlockFile, withFixedCrc } from './block';
import { listProfiles } from './library';
import { MockStick } from './mock';
import { Stick } from './protocol';

const yes = async () => true;
const noop = () => {};
const change = (b: Uint8Array) => {
  const copy = b.slice(); copy[0x216] ^= 2;
  return withFixedCrc(copy);
};
async function setup() {
  const s = await connectDemo();
  const t = s.transport as MockStick;
  await readMetadata(s, 'info');
  return { s, t, wanted: change(s.original) };
}
afterEach(() => vi.restoreAllMocks());

describe('alternate profile transactions', () => {
  it('refuses unknown inventory, unsupported generations, non-primary sources, wrong firmware and bad selectors', async () => {
    const { s, t, wanted } = await setup();
    const info = s.capability!;
    for (const n of [-1, 0, 1.5, 8, NaN]) await expect(writeSlot(s, n, wanted, yes, noop)).rejects.toThrow(/unavailable/);
    let wrong = wanted.slice(); wrong[8]++;
    expect(slotWriteRefusal(s, 2, wrong)).toMatch(/firmware/);
    wrong = wanted.slice(); wrong[11] |= 2;
    expect(slotWriteRefusal(s, 2, wrong)).toMatch(/interface/);
    s.capability = { ...info, slots: 4 };
    await expect(writeSlot(s, 2, wanted, yes, noop)).rejects.toThrow(/primary/);
    s.capability = { ...info, generation: 'XT' };
    await expect(writeSlot(s, 2, wanted, yes, noop)).rejects.toThrow(/XT2/);
    s.capability = undefined;
    await expect(writeSlot(s, 2, wanted, yes, noop)).rejects.toThrow(/inventory/);
    expect(t.commands).toEqual([]);
    expect(t.writes).toBe(0);
  });

  it('treats unknown future generations and conflicting USB versions as unsafe for commands', async () => {
    const { s, t, wanted } = await setup();
    const original = s.capability!;
    for (const generation of ['XT20', 'XT3', 'XT2Plus', 'V20']) {
      s.capability = { ...original, generation };
      expect(knownSlots(s)).toBeUndefined();
      expect(switchRefusal(s, 2)).toContain('inventory');
      expect(() => readSlot(s, 2)).toThrow(/XT2/);
      await expect(applyToStick(s, wanted, noop)).rejects.toThrow(/generation/);
      await expect(applyToStick(s, wanted, noop, undefined, { mask: 8 })).rejects.toThrow(/XT2/);
    }
    s.capability = { ...original, generation: ' xt2.1 ' };
    expect(knownSlots(s)).toBe(5);
    const controller = await preflight(s);
    s.capability = { ...original, version: original.version + 1 };
    expect(knownSlots(s)).toBeUndefined();
    expect(switchRefusal(s, 2)).toContain('disagree');
    expect(() => controller.assertCurrent()).toThrow(/disagree/);
    await expect(applyToStick(s, wanted, noop)).rejects.toThrow(/disagree/);
    await expect(writeSlot(s, 2, wanted, yes, noop)).rejects.toThrow(/disagree/);
    expect(t.commands).toEqual([]);
    expect(t.writes).toBe(0);
  });

  it('preserves ambiguous detents in full, partial, automatic and alternate writes', async () => {
    const { s, t, wanted } = await setup();
    s.productId = 0x13d;
    const changed = wanted.slice();
    changed[0xb17] ^= 1;
    const confirmGame = vi.fn(yes);
    await expect(applyToStick(s, changed, noop)).rejects.toThrow(/detent format/);
    await expect(applyToStick(s, changed, noop, undefined, { mask: 1 })).rejects.toThrow(/detent format/);
    await expect(applyToStick(s, changed, noop, undefined, { confirmGame })).rejects.toThrow(/detent format/);
    expect(confirmGame).not.toHaveBeenCalled();
    await expect(writeSlot(s, 1, changed, yes, noop)).rejects.toThrow(/detent format/);
    const old = t.slots.get(2)!.slice();
    old[0x78f] ^= 1;
    t.slots.set(2, withFixedCrc(old));
    const approve = vi.fn(yes);
    await expect(writeSlot(s, 2, wanted, approve, noop)).rejects.toThrow(/detent format/);
    expect(approve).not.toHaveBeenCalled();
    expect(t.slot).toBe(0);
    expect(t.writes).toBe(0);
    await applyToStick(s, wanted, noop);
    expect(t.writes).toBe(1);
  });
  it('restores the primary before asking, without releasing the USB lock or mutating a cancelled slot', async () => {
    const { s, t, wanted } = await setup();
    const previous = t.slots.get(2)!.slice();
    const result = await writeSlot(s, 2, wanted, async (snapshot, preview) => {
      expect(snapshot).toMatchObject({ slot: 2, blank: false });
      expect(t.slot).toBe(0);
      await expect(checkStick(s)).rejects.toThrow(/another operation/i);
      snapshot.data.fill(0); preview.fill(0);
      return false;
    }, noop);
    expect(result).toBeUndefined();
    expect(t.writes).toBe(0);
    expect(sameConfig(t.slots.get(2)!, previous)).toBe(true);
    expect(s.checked?.ok).toBe(true);
  });

  it('rejects missing or corrupt data, ignored selection and disagreement with the inventory', async () => {
    const { s, t, wanted } = await setup();
    t.slots.set(2, wanted);
    await expect(writeSlot(s, 2, wanted, yes, noop)).rejects.toThrow(/already/);
    t.slots.set(2, t.flash.slice());
    await expect(writeSlot(s, 2, wanted, yes, noop)).rejects.toThrow(/ignored/);
    t.slots.get(2)![10] ^= 2;
    await expect(writeSlot(s, 2, wanted, yes, noop)).rejects.toThrow(/no valid/);
    t.slots.delete(2);
    await expect(writeSlot(s, 2, wanted, yes, noop)).rejects.toThrow(/no valid/);
    t.slots.set(1, t.flash.slice());
    await expect(writeSlot(s, 1, wanted, yes, noop)).rejects.toThrow(/empty/);
    expect(t.slot).toBe(0);
    expect(t.writes).toBe(0);
  });

  it.each([0, 2])('stops if slot %i changes while the user is reviewing', async n => {
    const { s, t, wanted } = await setup();
    await expect(writeSlot(s, 2, wanted, async () => {
      if (n) t.slots.set(n, change(t.slots.get(n)!)); else t.flash = change(t.flash);
      return true;
    }, noop)).rejects.toThrow(/changed/);
    expect(t.slot).toBe(0);
    expect(t.writes).toBe(0);
  });

  it('backs up both configurations, verifies the new contents and keeps the original as the baseline', async () => {
    const { s, t, wanted } = await setup();
    s.source = 'device';
    const previous = t.slots.get(2)!;
    const result = await writeSlot(s, 2, wanted, yes, noop);
    const saved = (await listProfiles()).filter(p => p.kind === 'backup' && p.unit === s.unit);
    for (const block of [s.original, previous])
      expect(saved.some(p => sameConfig(block, loadBlockFile(p.file)))).toBe(true);
    expect(sameConfig(result!.data, wanted)).toBe(true);
    expect(sameConfig(s.original, t.flash)).toBe(true);
    expect(t.slot).toBe(0);
    expect(t.writes).toBe(1);
    expect(s.slotPending).toBe(false);
    expect(s.capability).toBeUndefined();
    expect(s.checked).toMatchObject({ how: 'write', ok: true });
  });

  it('creates a slot only after a blank read and observes it in a fresh inventory', async () => {
    const { s, t, wanted } = await setup();
    const result = await writeSlot(s, 3, wanted, async snapshot => snapshot.blank, noop);
    expect(sameConfig(result!.data, wanted)).toBe(true);
    expect(t.slot).toBe(0);
    expect(t.writes).toBe(1);
    await readMetadata(s, 'info');
    expect(s.capability?.slots).toBe(13);
  });

  it('leaves a failed stream alone and blocks more writes until primary selection has been verified', async () => {
    const { s, t, wanted } = await setup();
    vi.spyOn(Stick.prototype, 'writeBlock').mockRejectedValueOnce(new Error('disconnected in transfer'));
    await expect(writeSlot(s, 2, wanted, yes, noop)).rejects.toThrow(/disconnected/);
    expect(t.commands.at(-1)?.arg).toBe(2);
    expect(s.slotPending).toBe(true);
    expect(s.checked?.ok).toBe(false);
    await expect(applyToStick(s, wanted, noop)).rejects.toThrow(/primary/);
    await expect(readSlot(s, 2)).rejects.toThrow(/primary/);
    const other = new MockStick(); other.token[0] ^= 1;
    await expect(checkStick(s, other)).rejects.toThrow(/different/);
    expect(other.commands).toEqual([]);
    await checkStick(s);
    expect(s.slotPending).toBe(false);
    expect(s.checked?.ok).toBe(true);
    expect(t.slot).toBe(0);
  });
});
