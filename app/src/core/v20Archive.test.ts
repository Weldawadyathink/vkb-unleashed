import { createHash } from 'node:crypto';
import { emptyBank } from './macros';
import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { ngExample } from '../../tests/v20Peer';
import { createNgArchive, readNgArchive } from './v20Archive';

const blob = (bytes: Uint8Array) => new Blob([bytes as BlobPart]);
const pair = (slot: number) => {
  const data = ngExample();
  data.set([0x87, 0x60, 0x51, 0xbf], 0);
  data[3083] = slot;
  data[6143] = 200 - slot;
  return { slot, data };
};
const version = 0x220c;

describe('portable V20 backups', () => {
  it('keeps all raw bytes for non-contiguous slots and excludes restore metadata from the manifest', async () => {
    const copies = [7, 0, 2].map(slot => ({ ...pair(slot), mark: 'private', productName: 'personal', serial: 'unit' }));
    const result = createNgArchive(copies, version);
    copies[1].data.fill(0);
    const bytes = await result;
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(['manifest.json', 'manifest.sha256', 'slot-0.bin', 'slot-2.bin', 'slot-7.bin']);
    const manifest = JSON.parse(new TextDecoder().decode(files['manifest.json']));
    expect(Object.keys(manifest).sort()).toEqual(['created', 'format', 'hashes', 'mask', 'version']);
    expect(manifest.mask).toBe(0x85);
    const loaded = await readNgArchive(blob(bytes));
    expect(loaded.version).toEqual(version);
    expect(loaded.copies).toEqual([0, 2, 7].map(pair));
  });

  it('handles the maximum slot count, and devices without slot zero', async () => {
    for (const slots of [[0, 1, 2, 3, 4, 5, 6, 7], [7]]) {
      const copies = slots.map(pair);
      const bytes = await createNgArchive(copies, version);
      expect((await readNgArchive(blob(bytes))).copies).toEqual(copies);
    }
  });

  it('stores a stable optional macro bank together with all eight pairs and preserves version 1 without it', async () => {
    const copies = Array.from({ length: 8 }, (_, i) => pair(i));
    const original = emptyBank();
    original[120] = 6;
    const draft = original.slice();
    const pending = createNgArchive(copies, version, draft);
    draft[120] = 5;
    const archive = await pending;
    expect(archive.length).toBeLessThan(56 * 1024);
    const loaded = await readNgArchive(blob(archive));
    expect(loaded.macros).toEqual(original);
    expect(loaded.copies).toEqual(copies);
    const plain = await createNgArchive(copies, version);
    expect((await readNgArchive(blob(plain))).macros).toBeUndefined();
    expect(new TextDecoder().decode(unzipSync(plain)['manifest.json'])).toContain('v20-backup/1');
  });

  it('checks the format, marker, firmware, inventory and exact macro contents independently', async () => {
    const bank = emptyBank();
    const modern = [pair(0)];
    const old = pair(0);
    old.data.set([0x88, 0x19], 6);
    await expect(createNgArchive([pair(2)], version, bank)).rejects.toThrow(/slot 0/);
    await expect(createNgArchive(modern, version + 1, bank)).rejects.toThrow(/firmware/);
    await expect(createNgArchive([old], 0x1988, bank)).rejects.toThrow(/modern/);
    await expect(createNgArchive(modern, version, bank.slice(1))).rejects.toThrow(/1,024/);
    const files = unzipSync(await createNgArchive(modern, version, bank));
    const read = () => readNgArchive(blob(zipSync(files, { level: 0 })));
    const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
    const meta = JSON.parse(new TextDecoder().decode(files['manifest.json']));
    const update = () => {
      files['manifest.json'] = new TextEncoder().encode(JSON.stringify(meta));
      files['manifest.sha256'] = new TextEncoder().encode(hash(files['manifest.json']));
    };
    expect(meta.format).toBe('vkb-unleashed/v20-backup/2');
    files['macros.mcr'][39]++;
    await expect(read()).rejects.toThrow(/checksum mismatch in macros/);
    files['macros.mcr'][1020] = 0;
    meta.hashes['macros.mcr'] = hash(files['macros.mcr']); update();
    await expect(read()).rejects.toThrow(/marker/);
    files['macros.mcr'] = bank;
    meta.hashes['macros.mcr'] = hash(bank);
    meta.format = 'vkb-unleashed/v20-backup/1'; update();
    await expect(read()).rejects.toThrow(/format/);
    meta.format = 'vkb-unleashed/v20-backup/2';
    delete files['macros.mcr'];
    delete meta.hashes['macros.mcr']; update();
    await expect(read()).rejects.toThrow(/format/);
  });

  it('refuses mixed controllers, repeated slots, empty inventories, and incomplete pairs', async () => {
    const other = pair(1);
    other.data[18]++;
    for (const group of [[], [pair(0), pair(0)], [pair(-1)], [pair(8)], [pair(0), other], [{ slot: 0, data: new Uint8Array(6144) }]])
      await expect(createNgArchive(group, version)).rejects.toThrow();
    await expect(createNgArchive([pair(1)], 0)).rejects.toThrow(/inventory/);
  });

  it('declines modified metadata, damaged pairs, missing and extra entries and compressed or oversized ZIPs', async () => {
    const bytes = await createNgArchive([pair(0), pair(7)], version);
    const files = unzipSync(bytes);
    const read = () => readNgArchive(blob(zipSync(files, { level: 0 })));
    files['slot-7.bin'][99]++;
    await expect(read()).rejects.toThrow(/checksum mismatch/);
    files['slot-7.bin'][99]--;
    files['manifest.json'][12]++;
    await expect(read()).rejects.toThrow(/manifest/);
    files['manifest.json'][12]--;
    // Keep one stored slot so the mixed archive is large enough to reach the member checks.
    const compressed = zipSync({ ...files, 'slot-7.bin': [files['slot-7.bin'], { level: 0 }] });
    await expect(readNgArchive(blob(compressed))).rejects.toThrow(/unmodified/);
    await expect(readNgArchive(blob(new Uint8Array(56 * 1024 + 1)))).rejects.toThrow(/56 KiB/);
    files['slot-1.bin'] = files['slot-7.bin'];
    await expect(read()).rejects.toThrow(/missing slot/);
    delete files['slot-1.bin'];
    delete files['slot-7.bin'];
    await expect(read()).rejects.toThrow(/missing slot/);
    files['extra.txt'] = new Uint8Array(1);
    await expect(read()).rejects.toThrow(/unmodified/);
  });
});
