import 'fake-indexeddb/auto';
import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { CollectionSession, createCollection, localCollection, readCollection, type CollectionItem } from './collection';
import { emptyBank } from './macros';
import { demoBlock } from './mock';
import { deleteBank, deleteProfile, listBanks, listProfiles, loadRules, saveBank, saveProfile, storeRules } from './library';
import { loadNames, readControlNameFile, saveNames } from './controlNames';
import { readTemplates } from './ruleTransfer';
import { importSheets, removeSheet, saveSheet, sheets } from './sheetLibrary';
import { listNg, removeNg, saveNg } from './v20Library';
import { ngDemo } from './v20Demo';
import { bindingFile, emptySheet, TITLE_LIMIT } from './bindings';
import { routeDrop } from './dropped';

const file = (bytes: Uint8Array) => new File([bytes as BlobPart], 'backup.zip');
const sheet = { ...emptySheet(), title: 'Carrier ops', notes: 'Launch',
  actions: { a32: { control: 'Wing', action: 'Fold', output: 'Slider' } } };
const item: CollectionItem = { type: 'sheet', device: 'Test', modified: 123, file: bindingFile(sheet) };

describe('portable library backup', () => {
  it('moves saved data across the three stores, excluding authorizations and local identifiers', async () => {
    const original = demoBlock();
    const source = { unit: 'private-unit-ID', productId: 0x200, name: 'Controller', original, checked: { ok: true } };
    const profile = await saveProfile(source, original, 'Duel');
    const bank = await saveBank(source, emptyBank(), 'Bank', true);
    const pair = await saveNg(ngDemo());
    const binding = await saveSheet(sheet, 'NG');
    const key = 'device:' + source.unit;
    const names = await saveNames(key, new Map(), new Map([[2, 'Elevator trim']]));
    await storeRules(source.unit, [{ game: 'Simulator.exe', automatic: true, profile: profile.id, version: profile.updated, enabled: true }]);
    const session = new CollectionSession();
    const local = await session.handle({ action: 'list' });
    if (!('preview' in local)) throw new Error('No preview.');
    expect(local.preview.rows.map(r => r.type)).toEqual(['profile', 'macro', 'v20', 'sheet', 'names', 'rules']);
    expect(local.preview.rows[4].name).toBe(local.preview.rows[5].name);
    expect(local.preview.warnings).toEqual([]);
    // Change local data after the preview. Export must use the reviewed snapshot.
    await deleteProfile(profile.id); await deleteBank(bank.id); await removeNg(pair.id); await removeSheet(binding);
    const stale = await localCollection();
    expect(stale.warnings[0]).toContain('Game rules omitted');
    await saveNames(key, names, new Map()); await storeRules(source.unit, []);
    const result = await session.handle({ action: 'export', selected: [0, 1, 2, 3, 4, 5] });
    if (!('file' in result)) throw new Error('No backup.');
    const raw = new TextDecoder().decode(result.file);
    for (const secret of [source.unit, profile.id, pair.id, bank.id, '"automatic"', '"verified"', '"revision"'])
      expect(raw).not.toContain(secret);
    const input = file(result.file);
    expect((await routeDrop([input])).target).toBe('collection');
    const restore = new CollectionSession();
    const opened = await restore.handle({ action: 'open', file: input });
    expect(opened).toMatchObject({ preview: { source: 'zip', rows: local.preview.rows } });
    await expect(restore.handle({ action: 'import', selected: [0, 4] })).rejects.toThrow(/separately/);
    expect(await listProfiles()).toHaveLength(0);
    const jobs = [0, 1, 2, 3];
    const first = await restore.handle({ action: 'import', selected: jobs });
    if (!('summary' in first)) throw new Error('No import result.');
    expect(first.summary.map(s => s.outcome)).toEqual([2, 1, 1].map(added => ({ added, renamed: 0, skipped: 0 })));
    const repeated = await restore.handle({ action: 'import', selected: jobs });
    if (!('summary' in repeated)) throw new Error('No import result.');
    expect(repeated.summary.map(s => s.outcome)).toEqual([2, 1, 1].map(skipped => ({ added: 0, renamed: 0, skipped })));
    const [copy] = await listProfiles();
    expect(copy.file).toEqual(profile.file);
    expect(copy.verified).toBe(false);
    expect(copy.unit).toBeUndefined();
    expect(copy.id).not.toBe(profile.id);
    expect((await listBanks())[0].file).toEqual(bank.file);
    expect((await listNg())[0].mark).toBeUndefined();
    expect((await listNg())[0].demo).toBe(true);
    expect((await sheets())[0].sheet).toEqual(sheet);
    expect(await loadRules(source.unit)).toEqual([]);
    expect((await loadNames(key)).size).toBe(0);
    const labels = await restore.handle({ action: 'save', index: 4 });
    const rules = await restore.handle({ action: 'save', index: 5 });
    if (!('file' in labels && 'file' in rules)) throw new Error('Missing attachments.');
    expect(readControlNameFile(labels.file)).toEqual(names);
    expect(readTemplates(rules.file)[0]).toMatchObject({ game: 'Simulator.exe', name: 'Duel' });
  });

  it('limits selection and clears the previous snapshot after a failed open', async () => {
    const archive = await createCollection([item]);
    const session = new CollectionSession();
    await session.handle({ action: 'open', file: file(archive) });
    for (const selected of [[0, 0], [1], [NaN], [-1], [0.5], []])
      await expect(session.handle({ action: 'import', selected })).rejects.toThrow(/different items/);
    await expect(session.handle({ action: 'save', index: 0 })).rejects.toThrow(/name file/);
    const entries = unzipSync(archive);
    entries['sheet/0001.json'][5]++;
    await expect(session.handle({ action: 'open', file: file(zipSync(entries, { level: 0 })) })).rejects.toThrow(/checksum/);
    await expect(session.handle({ action: 'import', selected: [0] })).rejects.toThrow(/refresh/);
    const zip = (entries: Record<string, Uint8Array>) => file(zipSync(entries, { level: 0 }));
    await expect(readCollection(zip({ ...entries, 'unlisted.exe': Uint8Array.of(1) }))).rejects.toThrow(/unmodified/);
    await expect(readCollection(file(zipSync(entries, { level: 6 })))).rejects.toThrow(/unmodified/);
    await expect(createCollection([{ ...item, file: new Uint8Array(1000000) }])).rejects.toThrow(/JSON/);
    await expect(createCollection(Array(30).fill({ ...item, file: new Uint8Array(1000000) }))).rejects.toThrow(/24 MiB/);
  });

  it('keeps conflicting binding sheets without duplicating aliases on retry or replacing existing revisions', async () => {
    const title = 'C'.repeat(TITLE_LIMIT);
    const original = await saveSheet({ ...sheet, title }, 'Control');
    const changed = { ...original, sheet: { ...sheet, title, notes: 'Landing' } };
    expect(await importSheets([changed, changed])).toEqual({ added: 1, skipped: 1, renamed: 1 });
    expect(await importSheets([changed])).toEqual({ added: 0, skipped: 1, renamed: 0 });
    const local = await sheets();
    expect(local.find(b => b.id === original.id)).toEqual(original);
    const copy = local.find(b => b.sheet.notes === 'Landing')!;
    expect(copy.sheet.title).toBe('C'.repeat(TITLE_LIMIT - 4) + ' (2)');
    expect(copy.revision).toBe(1);
    await expect(importSheets([{ ...changed, modified: -1 }])).rejects.toThrow(/details/);
    expect(await sheets()).toEqual(local);
  });
});
