import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import type { MockStick } from './mock';
import { applyToStick, connectDemo } from '../session';
import { withFixedCrc } from './block';
import { firstGame, matcher, forGame, unsafeAutomatic, validateRules, needsReview, type LibraryRule, WRITE_INTERVAL } from './games';
import { loadRules, saveProfile, storeRules, updateProfile } from './library';

const rule = (game: string, profile = 'p1'): LibraryRule => ({ game, enabled: true, automatic: false, profile, version: 100 });
const one = rule('DCS.exe'), two = rule('X-Plane'), exit = rule('');

describe('game switching', () => {
  it('requires review of grip, timing, undocumented and identity changes across all split regions', async () => {
    const { original } = await connectDemo();
    for (let at = 0x31c; at < 0x330; at++) {
      const next = original.slice();
      next[at] ^= 1;
      expect(unsafeAutomatic(original, next)).toBe(true);
    }
  });

  it('performs a fresh priority check after the backup, with no write on cancellation or process errors', async () => {
    const s = await connectDemo();
    const t = s.transport as MockStick;
    const target = t.flash.slice();
    target[0x20c] ^= 8;
    const steps: string[] = [];
    const write = (confirmGame: () => Promise<boolean>) =>
      applyToStick(s, withFixedCrc(target), p => steps.push(p), undefined, { confirmGame });
    await expect(write(async () => firstGame([one, two], ['X-Plane', 'DCS.exe']) === two)).rejects.toThrow('game changed');
    expect(steps.at(-2)).toMatch(/recovery copy/);
    expect(steps.at(-1)).toMatch(/Confirming the game/);
    await expect(write(async () => { throw new Error('Scan unavailable'); })).rejects.toThrow('Scan unavailable');
    await expect(write(async () => { s.unit = 'other'; return true; })).rejects.toThrow('controller changed');
    expect(t.writes).toBe(0);
    expect(s.checked?.ok).toBe(true);
  });

  it('matches after two observations, orders rules, handles exits and never writes on idle startup', () => {
    const sample = matcher([one, two, exit]);
    for (const names of [[], [], ['DCS.exe'], [], ['X-Plane']]) expect(sample(names)).toBeUndefined();
    expect(sample(['x-plane'])).toEqual({ rule: two });
    expect(sample(['X-PLANE'])).toBeUndefined();
    expect(sample(['X-Plane', 'dcs.exe'])).toBeUndefined();
    expect(sample(['X-Plane', 'DCS.exe'])).toEqual({ rule: one });
    expect(sample([])).toBeUndefined();
    expect(sample([])).toEqual({ rule: exit });
    expect(sample([])).toBeUndefined();
  });
  it('clears the offer once on exit, respects disabled rules and exact basenames', () => {
    const sample = matcher([one, { ...two, enabled: false }]);
    sample(['DCS.exe']);
    expect(sample(['DCS.exe'])).toEqual({ rule: one });
    sample(['DCS.exe.ini', 'X-Plane']);
    expect(sample(['X-Plane'])).toEqual({ rule: null });
    expect(sample([])).toBeUndefined();
  });
  it('validates lists before storing them, with a separate set per unit', async () => {
    for (const name of ['/bin/foo', 'foo\\exe', '.', '..', ' C', 'a\n', 'a:exe', 'x'.repeat(129)]) {
      expect(() => validateRules([rule(name)])).toThrow();
    }
    expect(() => validateRules([one, rule('dCs.exe')])).toThrow(/already/);
    expect(() => validateRules([exit, exit])).toThrow(/already/);
    await storeRules('unit-one', [one, exit]);
    expect(await loadRules('unit-one')).toEqual([one, exit]);
    expect(await loadRules('unit-two')).toEqual([]);
  });
  it('keeps a concurrent rule edit when another window saves a stale copy', async () => {
    const unit = 'shared-game-rules';
    await storeRules(unit, [one], []);
    const saved = await loadRules(unit);
    const attempts = await Promise.allSettled([storeRules(unit, [one, two], saved), storeRules(unit, [exit], saved)]);
    expect(attempts.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter(r => r.status === 'rejected')).toHaveLength(1);
    expect(await loadRules(unit)).toEqual([one, two]);
  });
  it('pins a saved version and requires verified same-unit settings for automatic writes', async () => {
    const s = await connectDemo();
    const p = await saveProfile(s, s.original, 'Verified');
    const automatic = { ...rule('Simulator', p.id), version: p.updated, automatic: true };
    expect(p.verified).toBe(true);
    const changed = s.original.slice();
    changed[0x20c] ^= 1;
    changed[0x80] ^= 1;
    const next = forGame({ ...s, original: withFixedCrc(changed) }, p, automatic);
    expect(next[0x20c]).toBe(s.original[0x20c]);
    expect(next[0x80]).toBe(changed[0x80]);
    expect(() => forGame({ ...s, unit: 'different' }, p, automatic)).toThrow(/verified|verification/);
    changed[0x0a] ^= 1;
    expect(() => forGame({ ...s, original: withFixedCrc(changed) }, p, automatic)).toThrow(/Device/);
    const updated = await updateProfile(p.id, p.name, '', changed);
    expect(updated.verified).toBe(false);
    expect(() => forGame(s, updated, automatic)).toThrow(/changed/);
    expect(() => forGame(s, updated, { ...automatic, version: updated.updated })).toThrow(/verification/);
    expect(() => forGame(s, updated, { ...automatic, version: updated.updated, automatic: false })).not.toThrow();
  });
  it('holds off when a transfer, pending edits, disconnection or cooldown prevent a switch', () => {
    const state = { checked: true, changed: false, busy: false, disconnected: false, lastAttempt: 5 };
    expect(needsReview(state, WRITE_INTERVAL + 5)).toBe('');
    expect(needsReview(state, WRITE_INTERVAL)).toMatch(/cooldown/);
    for (const key of ['checked', 'changed', 'busy', 'disconnected'] as const)
      expect(needsReview({ ...state, [key]: !state[key] }, WRITE_INTERVAL + 10)).toBeTruthy();
  });
});
