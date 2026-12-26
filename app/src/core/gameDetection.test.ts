import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import { startGameGroup, type GameMember } from '../gameDetection';
import { reviewGameSlot } from '../gameSlots';
import { connectDemo } from '../session';
import { readMetadata } from '../usbMetadata';
import type { GameRule } from './games';
import { deleteProfile, getProfile, saveProfile, storeRules, verifyRules } from './library';
import type { MockStick } from './mock';
import { withFixedCrc } from './block';

const noop = () => {};
async function member(id: number, kind: 'slot' | 'auto' | 'review') {
  const session = await connectDemo(false, undefined, id === 1 ? 'gladiator' : 'omni');
  const base = { enabled: true, game: 'Sim.exe' };
  let rule: GameRule;
  if (kind === 'slot') {
    await readMetadata(session, 'info');
    const { fingerprint } = await reviewGameSlot(session, 2);
    rule = { ...base, slot: 2, fingerprint, automatic: true };
    session.capability = undefined;
  } else {
    const saved = await saveProfile(session, session.original, 'Original');
    rule = { ...base, profile: saved.id, version: saved.updated, automatic: kind === 'auto' };
  }
  const rules = [rule];
  await storeRules(session.unit!, rules);
  const value: GameMember = { id, session, games: { rules, ready: () => '', begin: vi.fn(), stop: noop } };
  const device = session.transport as MockStick;
  device.commands.length = 0;
  return { ...value, device };
}

describe('starting game detection across controllers', () => {
  it('rechecks rules and the exact saved upload together after a slow process lookup', async () => {
    const { session, games } = await member(1, 'auto');
    const rule = games.rules[0];
    if (rule.slot !== undefined) throw new Error('Missing test profile.');
    const saved = await getProfile(rule.profile);
    const verify = () => verifyRules(session.unit!, games.rules, saved);
    await verify();
    saved.file[1] ^= 32;
    await expect(verify()).rejects.toThrow(/profile changed/);
    saved.file[1] ^= 32;
    await storeRules(session.unit!, []);
    await expect(verify()).rejects.toThrow(/rules changed/);
    await storeRules(session.unit!, games.rules);
    await deleteProfile(saved.id);
    await expect(verify()).rejects.toThrow(/profile changed/);
  });

  it('checks each controller before arming either and leaves both in primary without writes', async () => {
    const first = await member(1, 'slot'), second = await member(2, 'auto');
    const steps: string[] = [];
    await startGameGroup([first, second], text => {
      expect(first.games.begin).not.toHaveBeenCalled();
      steps.push(text);
    });
    expect(steps[0]).toContain('#1');
    expect(steps.at(-1)).toContain('#2');
    expect(first.games.begin).toHaveBeenCalledWith(expect.any(Function));
    expect(second.games.begin).toHaveBeenCalledWith(undefined);
    expect(first.device.commands.map(c => c.arg)).toEqual([2, 0]);
    expect(first.device.activeSlot).toBe(0);
    expect(first.device.writes + second.device.writes).toBe(0);
  });
  it('leaves a verified slot disarmed when the other controller changed', async () => {
    const first = await member(1, 'slot'), second = await member(2, 'auto');
    second.device.flash[0x20c] ^= 1;
    second.device.flash = withFixedCrc(second.device.flash);
    await expect(startGameGroup([first, second], noop)).rejects.toThrow(/#2.*changed/);
    expect(first.games.begin).not.toHaveBeenCalled();
    expect(second.games.begin).not.toHaveBeenCalled();
    expect(first.device.slot).toBe(0);
    expect(first.device.writes + second.device.writes).toBe(0);
  });
  it('handles duplicates, stale rules, missing files and disconnects during the last verification', async () => {
    const first = await member(1, 'review'), second = await member(2, 'slot');
    await expect(startGameGroup([first, first], noop)).rejects.toThrow('only once');
    await expect(startGameGroup([first, second], step => {
      if (step.startsWith('#2')) first.games.ready = () => 'Disconnected';
    })).rejects.toThrow('Disconnected');
    first.games.ready = () => '';
    await storeRules(first.session.unit!, []);
    await expect(startGameGroup([first], noop)).rejects.toThrow('rules changed');
    await storeRules(first.session.unit!, first.games.rules);
    const library = first.games.rules[0];
    if (library.slot !== undefined) throw new Error('Expected a profile.');
    await deleteProfile(library.profile);
    await expect(startGameGroup([first], noop)).rejects.toThrow(/no longer exists/);
    expect(first.games.begin).not.toHaveBeenCalled();
    expect(second.games.begin).not.toHaveBeenCalled();
  });
});
