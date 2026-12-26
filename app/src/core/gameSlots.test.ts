import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { checkGameSlots, reviewGameSlot } from '../gameSlots';
import { connectDemo } from '../session';
import { readMetadata } from '../usbMetadata';
import { withFixedCrc } from './block';
import { validateRules, type SlotRule } from './games';
import { loadRules, storeRules } from './library';
import type { MockStick } from './mock';

const idle = () => {};
async function setup() {
  const s = await connectDemo();
  const t = s.transport as MockStick;
  await readMetadata(s, 'info');
  const { fingerprint } = await reviewGameSlot(s, 2);
  const rule: SlotRule = { slot: 2, game: 'Simulator', enabled: true, automatic: true, fingerprint };
  const exit: SlotRule = { ...rule, slot: 0, game: '', fingerprint: (await reviewGameSlot(s, 0)).fingerprint };
  return { s, t, rule, exit };
}

describe('onboard game rules', () => {
  it('stores the reviewed fingerprint without a library dependency and validates untrusted records', async () => {
    const { s, rule, exit } = await setup();
    expect(rule.fingerprint).toHaveLength(64);
    await storeRules(s.unit!, [rule, exit]);
    expect(await loadRules(s.unit!)).toEqual([rule, exit]);
    for (const bad of [{ slot: 8 }, { slot: 0.5 }, { automatic: false }, { fingerprint: 'xyz' },
      { profile: 'conflict' }, { version: 0 }, { slot: '0' }]) {
      expect(() => validateRules([{ ...rule, ...bad } as SlotRule])).toThrow('slot');
    }
  });
  it('reads each distinct slot once at start, verifies before activation and uses temporary switching', async () => {
    const { s, t, rule, exit } = await setup();
    t.commands.length = 0;
    const activate = await checkGameSlots(s, [rule, exit, { ...rule, game: 'Simulator2' }], idle);
    expect(t.commands.map(c => c.arg)).toEqual([2, 0, 0]);
    t.commands.length = 0;
    await activate(s, rule, idle, () => true);
    expect(t.activeSlot).toBe(2);
    await activate(s, exit, idle, () => true);
    expect(t.commands).toEqual([2, 0, 0x52, 0, 0x50].map(arg => ({ name: 'profile', arg })));
    expect(t.activeSlot).toBe(0);
    expect(t.writes).toBe(0);
    expect(t.startupSlot).toBe(0);
  });
  it('does not activate a replacement written into a reviewed slot during detection', async () => {
    const { s, t, rule } = await setup();
    const activate = await checkGameSlots(s, [rule], idle);
    const next = t.slots.get(2)!.slice(); next[0x20c] ^= 8;
    t.slots.set(2, withFixedCrc(next));
    await expect(activate(s, rule, idle, () => true)).rejects.toThrow(/changed/);
    expect(t.activeSlot).toBe(0);
    expect(t.slot).toBe(0);
    expect(s.slotPending).toBe(false);
    expect(t.writes).toBe(0);
  });
  it('checks the primary before an exit rule when a different profile is active', async () => {
    const { s, t, rule, exit } = await setup();
    const activate = await checkGameSlots(s, [rule, exit], idle);
    await activate(s, rule, idle, () => true);
    const next = t.flash.slice(); next[0x20c] ^= 8;
    t.flash = withFixedCrc(next);
    await expect(activate(s, exit, idle, () => true)).rejects.toThrow(/changed/);
    expect(t.activeSlot).toBe(2);
    expect(t.slot).toBe(0);
    expect(t.writes).toBe(0);
  });
  it('cannot review or return to a changed primary hidden behind an identical spare', async () => {
    const { s, t, rule, exit } = await setup();
    const activate = await checkGameSlots(s, [rule, exit], idle);
    await activate(s, rule, idle, () => true);
    t.slots.set(3, s.original.slice());
    t.slot = 3;
    t.flash[0x20c] ^= 8;
    t.flash = withFixedCrc(t.flash);
    t.commands.length = 0;
    await expect(activate(s, exit, idle, () => true)).rejects.toThrow(/primary profile changed/);
    expect(t.commands).toEqual([{ name: 'profile', arg: 0 }]);
    expect(t.activeSlot).toBe(2);
    t.activeSlot = 0;
    t.slot = 3;
    await expect(reviewGameSlot(s, 0)).rejects.toThrow(/primary profile differs/);
    expect(t.slot).toBe(0);
    expect(t.writes).toBe(0);
  });
  it('refuses automatic activation if a slot changes the undocumented mapping layer', async () => {
    const { s, t } = await setup();
    const other = t.slots.get(2)!.slice(); other[0xa00] ^= 1;
    t.slots.set(2, withFixedCrc(other));
    await expect(reviewGameSlot(s, 2)).rejects.toThrow(/unknown settings/);
    expect(t.activeSlot).toBe(0);
    expect(t.writes).toBe(0);
  });

  it('rejects changed slots, ignored selections and different hardware bindings', async () => {
    const { s, t, rule } = await setup();
    const other = t.slots.get(2)!.slice(); other[0x20c] ^= 8;
    t.slots.set(2, withFixedCrc(other));
    await expect(checkGameSlots(s, [rule], idle)).rejects.toThrow('changed');
    t.slots.set(2, t.flash.slice());
    await expect(reviewGameSlot(s, 2)).rejects.toThrow('primary');
    other[0x332] ^= 1;
    t.slots.set(2, withFixedCrc(other));
    await expect(reviewGameSlot(s, 2)).rejects.toThrow('calibration');
    expect(t.activeSlot).toBe(0);
    expect(t.writes).toBe(0);
  });
  it('cancels an obsolete match before the command and invalidates checks on new USB information', async () => {
    const { s, t, rule } = await setup();
    const activate = await checkGameSlots(s, [rule], idle);
    t.commands.length = 0;
    await expect(activate(s, rule, idle, async () => false)).rejects.toThrow('game changed');
    await expect(activate(s, rule, idle, async () => { throw new Error('Scan unavailable'); })).rejects.toThrow('Scan unavailable');
    await readMetadata(s, 'info');
    expect(() => activate(s, rule, idle, () => true)).toThrow('session changed');
    expect(t.commands).toEqual([2, 0, 2, 0].map(arg => ({ name: 'profile', arg })));
  });
});
