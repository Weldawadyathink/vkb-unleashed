import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { unzipSync, zipSync } from 'fflate';
import { beforeEach, expect, it } from 'vitest';
import { ngExample, V20Peer } from '../../tests/v20Peer';
import { readNgFile, writeNgFile } from './v20File';
import { capabilities } from './metadata';
import { NgRead } from './v20Usb';
import { backupNg, canRestoreNg, importNgLibrary, listNg, openNg, removeNg, saveNg } from './v20Library';
import { createNgLibraryZip, portableNg, readNgLibraryZip, reviewNgFiles } from './v20Transfer';
import { readLibraryZip } from './libraryTransfer';

async function clear() {
  await Promise.all((await listNg()).map(entry => removeNg(entry.id)));
}
beforeEach(clear);

it('round-trips raw records, file headers, demos and offline backups without restoring device trust', async () => {
  const data = ngExample();
  const raw = await saveNg({ name: 'Left', data });
  const demo = await saveNg({ name: 'Practice', data, demo: true });
  const header = readNgFile(writeNgFile(data)).header;
  const fromDisk = await saveNg({ name: 'Throttle', data, header });
  const [backup] = await backupNg('Base', 0x220c, [{ slot: 2, data }]);
  const entries = [raw, demo, fromDisk, backup];
  const items = entries.map(portableNg);
  const marked = items.map(item => ({ ...item, id: 'forged-id', mark: 'private-device-mark', unit: 'fake unit' }));
  const bytes = await createNgLibraryZip(marked);
  const files = unzipSync(bytes);
  expect(files['v20/0001.bin']).toEqual(raw.file);
  expect(files['v20/0003.cfg']).toEqual(fromDisk.file);
  expect(new TextDecoder().decode(files['library.json'])).not.toMatch(/forged|private-device|fake unit/);
  const zip = new Blob([bytes.slice()]);
  await expect(readLibraryZip(zip)).rejects.toThrow();
  const opened = await readNgLibraryZip(zip);
  await clear();
  const [a, b] = await Promise.all([importNgLibrary(marked), importNgLibrary(opened.items)]);
  expect(a.added + b.added).toBe(4);
  expect(a.skipped + b.skipped).toBe(4);
  const copies = await listNg();
  expect(copies).toHaveLength(4);
  for (const original of entries) {
    const copy = copies.find(item => item.name === original.name)!;
    expect(copy.id).not.toBe(original.id);
    expect(copy.id).not.toBe('forged-id');
    expect(copy.mark).toBeUndefined();
    expect(copy).not.toHaveProperty('unit');
    expect(copy).toMatchObject({ created: original.created, checksum: original.checksum });
    expect(copy.demo).toBe(original.demo);
    expect(copy.slot).toBe(original.slot);
    expect(copy.version).toBe(original.version);
    expect(copy.file).toEqual(original.file);
    expect(openNg(copy).data).toEqual(openNg(original).data);
  }
});

it('refuses a changed raw record, extra ZIP members, invalid backup slots and mismatched firmware', async () => {
  const [local] = await backupNg('Base', 0x220c, [{ slot: 0, data: ngExample() }]);
  const item = portableNg(local);
  const members = unzipSync(await createNgLibraryZip([item]));
  const read = () => readNgLibraryZip(new Blob([zipSync(members, { level: 0 }).slice()]));
  members['v20/0001.bin'][2000] ^= 32;
  await expect(read()).rejects.toThrow(/checksum/);
  members['v20/0001.bin'][2000] ^= 32;
  members['../extra'] = Uint8Array.of(1);
  await expect(read()).rejects.toThrow();
  delete members['../extra'];
  const original = new TextDecoder().decode(members['library.json']);
  for (const fake of [{ slot: -1 }, { slot: 8 }, { demo: true }, { version: 0x220b }, { name: '\u202ex' }]) {
    const manifest = JSON.parse(original);
    Object.assign(manifest.items[0], fake);
    members['library.json'] = new TextEncoder().encode(JSON.stringify(manifest));
    members['library.sha256'] = new TextEncoder().encode(createHash('sha256').update(members['library.json']).digest('hex'));
    await expect(read()).rejects.toThrow();
  }
  await clear();
  const changed = { ...item, file: item.file.slice() };
  changed.file[7] ^= 32;
  await expect(importNgLibrary([item, changed])).rejects.toThrow();
  expect(await listNg()).toEqual([]);
});

it('reviews explicit V20 files and resolves collisions without overwriting or adding duplicates', async () => {
  const raw = ngExample(), cfg = writeNgFile(raw);
  const file = (name: string, bytes: Uint8Array) => new File([bytes.slice()], name);
  const review = await reviewNgFiles([file('Pilot-v20.bin', raw), file('Pilot.cfg.bak', cfg),
    file('not a profile.bin', new Uint8Array(6144)), file('legacy.cfg', new Uint8Array(4096))]);
  expect(review.items.map(i => i.name)).toEqual(['Pilot', 'Pilot']);
  expect(review.rejected.map(x => x.name)).toEqual(['not a profile.bin', 'legacy.cfg']);
  expect(await listNg()).toEqual([]);
  expect(await importNgLibrary(review.items)).toEqual({ added: 2, skipped: 0, renamed: 1 });
  expect(await importNgLibrary(review.items)).toEqual({ added: 0, skipped: 2, renamed: 0 });
  const saved = await listNg();
  expect(saved.find(x => x.name === 'Pilot (2)')!.file).toEqual(cfg);
  expect(saved.find(x => x.name === 'Pilot')!.file).toEqual(raw);
});

it('removes real local permissions on transfer even when comparing against the same simulated device', async () => {
  const source = await NgRead.read(new V20Peer(), capabilities({ values: { 12: 'V20', 19: '#0105' }, version: 0x220c }), 0, () => {});
  const [backup] = await backupNg('Base', 0x220c, [{ slot: 0, data: source.original }], source);
  expect(await canRestoreNg(backup, source)).toBe(true);
  const bytes = await createNgLibraryZip([portableNg(backup)]);
  const moved = await readNgLibraryZip(new Blob([bytes.slice()]));
  await clear();
  await importNgLibrary(moved.items);
  const [saved] = await listNg();
  expect(saved.file).toEqual(backup.file);
  expect(saved.mark).toBeUndefined();
  expect(await canRestoreNg(saved, source)).toBe(false);
});
