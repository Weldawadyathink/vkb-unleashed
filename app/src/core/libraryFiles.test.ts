import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { cfgEncrypt, loadBlockFile, profileSizes, withFixedCrc } from './block';
import { emptyBank } from './macros';
import { demoBlock } from './mock';
import { FILE_LIMIT, reviewLibraryFiles, selectLibraryFiles } from './libraryFiles';
import { createLibraryZip, portableItems, readLibraryZip } from './libraryTransfer';
import { importLibrary, listBanks, listProfiles } from './library';

const asFile = (name: string, bytes: Uint8Array) => new File([bytes.slice()], name, { lastModified: 1200 });

it('reviews a mixed selection without writing, saves copies atomically and round-trips them in a ZIP', async () => {
  const profiles = profileSizes.map((size, i) => {
    const data = withFixedCrc(demoBlock().slice(0, size));
    return asFile(['Night.CfG', 'Left.cfg.BAK', 'Night.bin'][i], i === 2 ? data : cfgEncrypt(data));
  });
  const bank = emptyBank();
  bank[4] = 17;
  const files = [...profiles, asFile('Landing.mcr', bank), asFile('Launch.mcr.bak', bank), profiles[0]];
  const { items, rejected } = await reviewLibraryFiles(files);
  expect(rejected).toEqual([]);
  expect(items.map(i => [i.type, i.name, i.backup, i.updated])).toEqual([
    ['profile', 'Night', false, 1200], ['profile', 'Left', true, 1200], ['profile', 'Night', false, 1200],
    ['macro', 'Landing', false, 1200], ['macro', 'Launch', true, 1200], ['profile', 'Night', false, 1200],
  ]);
  expect(await listProfiles()).toHaveLength(0);
  expect(await listBanks()).toHaveLength(0);
  expect(await importLibrary(items)).toEqual({ added: 5, skipped: 1, renamed: 1 });
  expect(await importLibrary(items)).toEqual({ added: 0, skipped: 6, renamed: 0 });
  const saved = await listProfiles(), macros = await listBanks();
  expect(saved.every(p => !p.verified && !p.unit && !p.productId)).toBe(true);
  expect(macros.every(m => !m.unit && Buffer.from(bank).equals(m.file))).toBe(true);
  const zipped = await createLibraryZip(portableItems(saved, macros));
  const copies = await readLibraryZip(new Blob([zipped.slice()]));
  expect(copies.items).toHaveLength(5);
  for (const [i, size] of profileSizes.entries()) {
    const copy = copies.items.find(item => item.type === 'profile' && item.file.length === size)!;
    expect(copy.name).toBe(['Night', 'Left', 'Night (2)'][i]);
    const initial = new Uint8Array(await profiles[i].arrayBuffer());
    expect(loadBlockFile(copy.file)).toEqual(loadBlockFile(initial));
    if (i !== 2) expect(copy.file).toEqual(initial);
  }
});

it('checks extensions and sizes before reading, rejects damage and continues after a read error', async () => {
  const good = cfgEncrypt(demoBlock());
  const bad = good.slice(); bad[24] ^= 1;
  const omit = ['bank.dtb', 'notes.txt', 'firmware.vkb', 'tools.zip'].map(n => asFile(n, good));
  const skip = [asFile('bad.mcr', good), asFile('large.cfg', new Uint8Array(9000)),
    asFile('pair.bin', new Uint8Array(6144)), asFile('v20.cfg.bak', new Uint8Array(6208))];
  const reads = [...omit, ...skip].map(file => vi.spyOn(file, 'arrayBuffer'));
  const gone = asFile('busy.cfg', good);
  vi.spyOn(gone, 'arrayBuffer').mockRejectedValueOnce(new Error('sensitive path'));
  const { files, ignored } = selectLibraryFiles([...omit, ...skip, gone, asFile('bad.cfg', bad),
    asFile('no-marker.mcr', new Uint8Array(1024)), asFile('still ok.cfg', good)]);
  const reviewed = await reviewLibraryFiles(files, ignored);
  expect(reads.every(r => !r.mock.calls.length)).toBe(true);
  expect(reviewed.ignored).toBe(4);
  expect(reviewed.items.map(i => i.name)).toEqual(['still ok']);
  expect(reviewed.rejected).toHaveLength(7);
  expect(reviewed.rejected.filter(x => /V20/.test(x.reason))).toHaveLength(2);
  expect(JSON.stringify(reviewed)).not.toContain('sensitive path');
});

it('keeps selection order, strips unsafe names and bounds the work', async () => {
  const profile = cfgEncrypt(demoBlock());
  const files = Array.from({ length: 41 }, (_, n) => asFile('C:\\folder/' + n + '\u202e.cfg', profile));
  files.push(asFile('A'.repeat(119) + '🌐.cfg.bak', profile));
  const review = await reviewLibraryFiles(files);
  expect(review.items.map(item => item.name)).toEqual([...Array.from({ length: 41 }, (_, n) => String(n)), 'A'.repeat(119)]);
  const tooMany = Array(FILE_LIMIT + 1).fill(files[0]);
  expect(() => selectLibraryFiles(tooMany)).toThrow('4,096');
  await expect(reviewLibraryFiles(tooMany)).rejects.toThrow('4,096');
});

const folder = process.env.VKB_PROFILE_DIR;
it.skipIf(!folder)('imports reference .cfg and .bak files byte for byte', async () => {
  const samples = readdirSync(folder!).filter(s => /\.(cfg|bak)$/i.test(s))
    .map(name => asFile(name, readFileSync(join(folder!, name))));
  expect(samples.length).toBeGreaterThan(0);
  const review = await reviewLibraryFiles(samples);
  expect(review.rejected).toEqual([]);
  for (const [i, input] of samples.entries()) {
    expect(Buffer.from(await input.arrayBuffer()).equals(review.items[i].file), input.name).toBe(true);
    expect(review.items[i].backup).toBe(/\.bak$/i.test(input.name));
  }
});
