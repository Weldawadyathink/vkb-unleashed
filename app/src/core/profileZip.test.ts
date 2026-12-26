import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { it, expect, vi } from 'vitest';
import { cfgEncrypt } from './block';
import { emptyBank } from './macros';
import { demoBlock } from './mock';
import { reviewLibraryFiles, selectLibraryFiles } from './libraryFiles';
import { expandProfileZips } from './profileZip';

const cfg = cfgEncrypt(demoBlock());
const file = (bytes: Uint8Array, name = 'pack.zip') => new File([bytes.slice()], name);
const blob = (contents: Record<string, Uint8Array>, level: 0 | 6 = 6) => file(zipSync(contents, { level }));

it('opens only explicitly selected archives, keeps base names and discards unrelated and nested files', async () => {
  const zip = blob({ 'A/Stick.cfg': cfg, 'B/Throttle.cfg.BAK': cfg, 'Buttons.mcr': emptyBank(),
    'manual.txt': new Uint8Array(12000), 'nested.zip': zipSync({ 'hidden.cfg': cfg }), '__MACOSX/._Stick.cfg': cfg });
  const read = vi.spyOn(zip, 'arrayBuffer');
  const loose = file(cfg, 'Loose.cfg');
  const folder = selectLibraryFiles([zip, loose]);
  expect(folder.ignored).toBe(1);
  expect((await reviewLibraryFiles(folder.files)).items).toHaveLength(1);
  expect(read).not.toHaveBeenCalled();
  const { files } = selectLibraryFiles([zip, loose], true);
  const checked = await reviewLibraryFiles(files);
  expect(checked.rejected).toEqual([]);
  expect(checked.items.map(x => x.name)).toEqual(['Stick', 'Throttle', 'Buttons', 'Loose']);
  expect(checked.items[1].backup).toBe(true);
  expect(checked.items[2].file).toEqual(emptyBank());
  expect(checked.ignored).toBe(3);
});

it('checks archive CRCs including for stored macro banks, and validates the enclosed profile independently', async () => {
  const bytes = zipSync({ 'bank.mcr': emptyBank() }, { level: 0 });
  expect((await reviewLibraryFiles([file(bytes)])).items).toHaveLength(1);
  bytes[100] ^= 1;
  const broken = cfg.slice(); broken[150] ^= 1;
  const review = await reviewLibraryFiles([file(bytes), blob({ 'corrupt.cfg': broken }), blob({ 'OK.cfg': cfg })]);
  expect(review.items.map(x => x.name)).toEqual(['OK']);
  expect(review.rejected.map(x => x.name)).toEqual(['pack.zip', 'corrupt.cfg']);
});

it('keeps manifest and recovery formats separate, even with an otherwise valid profile', async () => {
  for (const [name, reason] of [['library.json', 'library ZIP'], ['macros/0001.mcr', 'library ZIP'],
    ['manifest.json', 'recovery'], ['slot-1.bin', 'recovery']]) {
    const result = await reviewLibraryFiles([blob({ 'OK.cfg': cfg, [name]: new Uint8Array(1024) })]);
    expect(result.items).toEqual([]);
    expect(result.rejected[0].reason).toContain(reason);
  }
});

it('bounds ZIP selections before reading, rejects unsafe paths and rejects partial archives', async () => {
  const sample = blob({ 'a.cfg': cfg });
  const read = vi.spyOn(sample, 'arrayBuffer');
  await expect(expandProfileZips(Array(129).fill(sample), 4096)).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
  const test = await expandProfileZips([
    blob({ 'too big.cfg': new Uint8Array(20000) }), blob({ '../not-a-path.cfg': cfg }),
    file(new Uint8Array(10)), file(zipSync({ 'a.cfg': cfg }).slice(0, -1)), blob({ 'readme.txt': cfg }),
    blob({ 'a.cfg': cfg, 'b.cfg': cfg }), sample,
  ], 1);
  expect(test.rejected).toHaveLength(6);
  expect(test.files.map(f => f.name)).toEqual(['a.cfg']);
});

const folder = process.env.VKB_PROFILE_DIR;
const archives = folder ? readdirSync(folder).filter(s => /\.zip$/i.test(s)) : [];
it.skipIf(!archives.length)('imports the published VKB profile ZIPs unchanged', async () => {
  const checked = await reviewLibraryFiles(archives.map(n => file(readFileSync(join(folder!, n)), n)));
  expect(checked.rejected).toEqual([]);
  expect(checked.items).toHaveLength(archives.length);
  for (const item of checked.items) {
    expect(readFileSync(join(folder!, item.name + '.cfg')).equals(item.file), item.name).toBe(true);
  }
});
