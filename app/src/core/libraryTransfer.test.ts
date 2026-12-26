import 'fake-indexeddb/auto';
import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { cfgEncrypt, withFixedCrc } from './block';
import { emptyBank } from './macros';
import { demoBlock } from './mock';
import { importLibrary, listBanks, listProfiles, loadRules, saveProfile, storeRules } from './library';
import { createLibraryZip, mergePlan, portableItems, readLibraryZip, type LibraryItem } from './libraryTransfer';

function item(name: string, type: 'profile' | 'macro' = 'profile', size = 4096): LibraryItem {
  const file = type === 'profile' ? cfgEncrypt(withFixedCrc(demoBlock().slice(0, size))) : emptyBank();
  return { type, name, file, created: 90000, updated: 95000, device: 'NJoy32', description: '', backup: false };
}
const text = new TextDecoder(), encode = (s: string) => new TextEncoder().encode(s);
const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const zip = (files: Record<string, Uint8Array>, level: 0 | 6 = 0) => new Blob([zipSync(files, { level }) as BlobPart]);
const update = (files: Record<string, Uint8Array>, change: (manifest: any) => void) => {
  const obj = JSON.parse(text.decode(files['library.json']));
  change(obj);
  files['library.json'] = encode(JSON.stringify(obj));
  files['library.sha256'] = encode(digest(files['library.json']));
};

describe('portable local library', () => {
  it('preserves file bytes, profile notes, macro banks and backup types for all three sizes', async () => {
    const entries = [item('Classic', 'profile', 1024), item('XT', 'profile', 2048), item('XT2'), item('Gear', 'macro')];
    entries[0].description = 'Per aircraft\nCruise ✈';
    entries[0].productId = 0x200;
    entries[1].backup = true;
    entries[3].backup = true;
    const bytes = await createLibraryZip(entries);
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toHaveLength(6);
    expect(files['profiles/0002.cfg']).toEqual(entries[1].file);
    expect(files['macros/0004.mcr']).toEqual(entries[3].file);
    const backup = await readLibraryZip(new Blob([bytes as BlobPart]));
    expect(backup.items).toEqual(entries);
  });

  it('keeps device trust, local storage IDs and automatic game rules out of both directions', async () => {
    const block = demoBlock(), source = { unit: 'unit-do-not-export', productId: 0x200, name: 'Controller', original: block, checked: { ok: true } };
    const p = await saveProfile(source, block, 'Local verified');
    expect(p.verified).toBe(true);
    const rule = { game: 'Secret Game.exe', automatic: true, enabled: true, profile: p.id, version: p.updated };
    await storeRules(source.unit, [rule]);
    const payload = await createLibraryZip(portableItems([p], []));
    const files = unzipSync(payload);
    const meta = text.decode(files['library.json']);
    for (const secret of [source.unit, p.id, rule.game, 'verified":true']) expect(meta).not.toContain(secret);
    update(files, m => Object.assign(m.items[0], { name: 'Imported item', verified: true, unit: source.unit, id: p.id }));
    const incoming = await readLibraryZip(zip(files));
    expect(incoming.items[0]).not.toHaveProperty('unit');
    await importLibrary(incoming.items);
    const got = await listProfiles();
    expect(got.find(x => x.id === p.id)).toMatchObject({ verified: true });
    const other = got.find(x => x.name === 'Imported item');
    expect(other?.id).not.toBe(p.id);
    expect(other?.verified).toBe(false);
    expect(other?.unit).toBeUndefined();
    expect(await loadRules(source.unit)).toEqual([rule]);
  });

  it('rejects extra, compressed, malformed, truncated and mismatched members even with a refreshed index', async () => {
    const bytes = await createLibraryZip([item('Test')]);
    const files = unzipSync(bytes);
    await expect(readLibraryZip(zip({ ...files, '../a': Uint8Array.of(1) }))).rejects.toThrow();
    await expect(readLibraryZip(zip(files, 6))).rejects.toThrow();
    await expect(readLibraryZip(new Blob([bytes.slice(0, 100)]))).rejects.toThrow();
    await expect(readLibraryZip(zip({ ...files, 'library.json': encode('{"format":"new"}') }))).rejects.toThrow(/manifest/);
    const path = 'profiles/0001.cfg';
    files[path][1000] ^= 1;
    await expect(readLibraryZip(zip(files))).rejects.toThrow(/checksum/);
    update(files, m => { m.items[0].sha256 = digest(files[path]); });
    await expect(readLibraryZip(zip(files))).rejects.toThrow(/checksum/);
    update(files, m => { m.items[0].path = '../b'; });
    await expect(readLibraryZip(zip(files))).rejects.toThrow(/Missing/);
    update(files, m => { m.items[0].name = 'Unsafe\u202e'; });
    await expect(readLibraryZip(zip(files))).rejects.toThrow(/details/);
    await expect(createLibraryZip([])).rejects.toThrow(/Select/);
  });

  it('preserves conflicting copies, detects previous numbered imports and bounds long names', () => {
    const p = item('A'.repeat(120)), q = { ...p, description: 'Different notes' };
    const plan = mergePlan([p], [p, q, q, item('Gear', 'macro')]);
    expect(plan.items).toHaveLength(2);
    expect(plan.skipped).toBe(2);
    expect(plan.renamed).toBe(1);
    expect(plan.items[0].name).toBe('A'.repeat(116) + ' (2)');
    expect(mergePlan([p, ...plan.items], [q]).skipped).toBe(1);
    expect(q.name.length).toBe(120);
  });

  it('rechecks concurrent imports in the transaction and leaves no partial records on failure', async () => {
    const items = [item('New file'), item('Engine', 'macro')];
    const results = await Promise.all([importLibrary(items), importLibrary(items)]);
    expect(results.map(x => x.added).sort()).toEqual([0, 2]);
    expect((await listProfiles()).filter(p => p.name === 'New file')).toHaveLength(1);
    expect((await listBanks()).filter(p => p.name === 'Engine')).toHaveLength(1);
    const rng = vi.spyOn(crypto, 'getRandomValues').mockImplementation(((a: Uint8Array) => a.fill(7)) as typeof crypto.getRandomValues);
    try {
      await expect(importLibrary([item('Abort 1'), item('Abort bank', 'macro'), item('Abort 2')])).rejects.toThrow();
    } finally { rng.mockRestore(); }
    expect((await listProfiles()).some(p => p.name.startsWith('Abort'))).toBe(false);
    expect((await listBanks()).some(p => p.name.startsWith('Abort'))).toBe(false);
  });
});

it('indexes numbered names across digit widths while keeping different notes and bytes', () => {
  const name = 'X'.repeat(115) + '✈️🚀X';
  expect(name.length).toBe(120);
  const source = item(name);
  const incoming = Array.from({ length: 111 }, (_, i) => ({ ...source, description: 'Variant ' + i }));
  const first = mergePlan([], incoming);
  expect(first.renamed).toBe(110);
  expect(first.items[1].name).toBe('X'.repeat(115) + '✈ (2)');
  expect(first.items[9].name).toBe('X'.repeat(115) + ' (10)');
  expect(first.items[99].name).toBe('X'.repeat(114) + ' (100)');
  expect(mergePlan(first.items, incoming.slice().reverse())).toEqual({ items: [], skipped: 111, renamed: 0 });
  const changed = incoming.map(row => ({ ...row, file: row.file.slice() }));
  changed[5].file[150] ^= 1;
  const edited = mergePlan(first.items, changed);
  expect(edited.renamed).toEqual(1);
  expect(edited.items[0].name).toBe('X'.repeat(114) + ' (112)');
  expect(edited.skipped).toBe(110);
});

it('only numbers real conflicts and never splits a surrogate pair at a suffix', () => {
  const a = item('B'.repeat(115) + '🚀xyz'), b = { ...a, description: 'New' };
  const result = mergePlan([a], [b, b]);
  expect(result.items.map(i => i.name)).toEqual(['B'.repeat(115) + ' (2)']);
  expect(result.skipped).toBe(1);
  const distinct = Array.from({ length: 140 }, (_, i) => ({ ...a, name: 'Aircraft ' + i }));
  expect(mergePlan([], distinct).items).toHaveLength(140);
  expect(mergePlan(distinct, distinct.map(t => ({ ...t, name: t.name.toUpperCase() }))).skipped).toBe(140);
  expect(mergePlan([item('Foo'), item('Foo (12)')], [{ ...item('foo'), description: 'Unrelated' }]).renamed).toBe(1);
});
