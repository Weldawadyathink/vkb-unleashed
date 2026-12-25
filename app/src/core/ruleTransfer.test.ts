import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { connectDemo } from '../session';
import { saveProfile, updateProfile } from './library';
import { forGame, type GameRule } from './games';
import { exportRules, matchRules, copyRules } from './ruleTransfer';

const file = (bytes: Uint8Array) => new Blob([bytes as BlobPart]);
const json = (data: unknown) => new Blob([JSON.stringify(data)]);
const slot: GameRule = { game: 'Racing', enabled: true, automatic: true, slot: 2, fingerprint: '1'.repeat(64) };
const exit: GameRule = { ...slot, game: '', slot: 0 };

describe('desktop game rule transfer', () => {
  it('transfers ordered assignments, discards permissions and matches by contents after a rename', async () => {
    const s = await connectDemo();
    const profile = await saveProfile(s, s.original, 'Cruise', 'Private notes');
    const rule = { game: 'DCS.exe', enabled: true, automatic: true, profile: profile.id, version: profile.updated };
    const raw = await exportRules([rule, slot, exit], [profile]);
    const text = new TextDecoder().decode(raw);
    for (const secret of [profile.id, s.unit!, 'Private notes', slot.fingerprint, 'automatic', 'enabled', 'verified'])
      expect(text).not.toContain(secret);
    const rows = JSON.parse(text);
    Object.assign(rows.rules[0], { enabled: true, automatic: true, verified: true, profile: profile.id });
    Object.assign(rows.rules[1], { fingerprint: 'b'.repeat(64), enabled: true });
    const local = { ...profile, id: 'only-on-destination', name: 'Cruise (2)', verified: false, unit: undefined, updated: 42 };
    const matches = await matchRules(json(rows), [local], []);
    expect(matches[0].profile).toBe(local);
    const checks = new Map([2, 0].map(n => [n, { slot: n, fingerprint: 'a'.repeat(64) }]));
    const copied = copyRules([], matches, checks);
    expect(copied).toEqual([
      { ...rule, automatic: false, enabled: false, profile: local.id, version: local.updated },
      { ...slot, enabled: false, fingerprint: 'a'.repeat(64) },
      { ...exit, enabled: false, fingerprint: 'a'.repeat(64) },
    ]);
    expect(() => forGame(s, local, copied[0])).not.toThrow();
    expect(() => copyRules([], matches, new Map())).toThrow(/Review/);
    expect(() => copyRules([], matches, new Map([[2, checks.get(0)!]]))).toThrow(/Review/);
  });

  it('never binds a rule by title alone, rejects stale source files and preserves local priority', async () => {
    const s = await connectDemo(), p = await saveProfile(s, s.original, 'Same');
    const rule = { game: 'X-Plane', profile: p.id, version: p.updated, automatic: false, enabled: true };
    const data = file(await exportRules([rule, slot, exit], [p]));
    const changed = s.original.slice(); changed[0x20c] ^= 1;
    const next = await updateProfile(p.id, p.name, '', changed);
    await expect(exportRules([rule], [next])).rejects.toThrow(/modified/);
    const existing = [{ ...slot, game: 'RACING' }];
    const items = await matchRules(data, [next, { ...p, kind: 'backup' }], existing);
    expect(items[0].profile).toBeUndefined();
    expect(items[1].conflict).toBe(true);
    expect(() => copyRules(existing, items.slice(0, 1), new Map())).toThrow(/matching/);
    expect(() => copyRules(existing, items.slice(1), new Map())).toThrow(/already/);
    const matched = await matchRules(data, [{ ...p, id: 'other', name: 'Other' }, p], existing);
    expect(matched[0].profile?.id).toBe(p.id);
    expect(copyRules(existing, [matched[0]], new Map())).toEqual([...existing, { ...rule, enabled: false }]);
    expect(existing).toHaveLength(1);
  });

  it('checks file size, paths, invisible controls, bounds, duplicates and merged capacity', async () => {
    const base = JSON.parse(new TextDecoder().decode(await exportRules([slot], [])));
    const t = base.rules[0];
    for (const rules of [[], Array(65).fill(t), [t, { ...t, game: 'RACING' }], [{ ...t, slot: 8 }],
      [{ ...t, slot: '1' }], [{ ...t, game: 'game\u202e.exe' }], [{ ...t, game: '/tmp/path' }],
      [{ ...t, type: 'library', name: 'A', sha256: 'X' }]]) {
      await expect(matchRules(json({ ...base, rules }), [], [])).rejects.toThrow();
    }
    for (const f of [new Blob(), file(new Uint8Array(128 * 1024 + 1)), new Blob(['{']), json({ format: 'bad' })])
      await expect(matchRules(f, [], [])).rejects.toThrow();
    const current = Array.from({ length: 64 }, (_, i) => ({ ...slot, game: 'game' + i }));
    const matches = await matchRules(json(base), [], current);
    expect(() => copyRules(current, matches, new Map([[2, slot]]))).toThrow(/64/);
    expect(() => copyRules(current, [], new Map())).toThrow();
  });
});
