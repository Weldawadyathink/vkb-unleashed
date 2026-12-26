import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { readNgFile, writeNgFile } from './v20File';
import { backupNg, listNg, ngExtension, openNg, removeNg, saveNg } from './v20Library';

describe('V20 library', () => {
  beforeEach(async () => {
    for (const { id } of await listNg()) await removeNg(id);
  });

  it('keeps exact raw copies in one transaction without including the USB identity', async () => {
    const copies = [0, 2, 7].map(slot => {
      const data = ngExample();
      data[0] = 255 - slot;
      data[3083] = slot;
      return { slot, data };
    });
    await backupNg('Throttle', 0x220c, copies);
    const entries = await listNg();
    expect(entries).toHaveLength(3);
    for (const item of entries) {
      expect(Object.keys(item).sort()).toEqual(['checksum', 'created', 'file', 'id', 'name', 'slot', 'version']);
      expect(ngExtension(item)).toBe('.bin');
      const pair = openNg(item);
      expect(pair.data).toEqual(copies.find(c => c.slot === item.slot)!.data);
      pair.data[99]++;
      expect(openNg(item).data[99]).toBe(0);
      item.file[5]++;
      expect(() => openNg(item)).toThrow(/Damaged/);
    }
    expect(openNg((await listNg())[0]).data).toHaveLength(6144);
  });

  it('rejects an invalid set before persisting even one record', async () => {
    const copy = { slot: 0, data: ngExample() };
    for (const bad of [copy, { ...copy, slot: 8 }, { slot: 2, data: new Uint8Array(6144) }])
      await expect(backupNg('Controller', 0x220c, [copy, bad])).rejects.toThrow();
    await expect(backupNg('Controller', 0x220c, [])).rejects.toThrow();
    expect(await listNg()).toEqual([]);
  });

  it('saves raw or wrapped drafts with their original format and no live write capability', async () => {
    const file = writeNgFile(ngExample());
    const pair = readNgFile(file);
    const cfg = await saveNg({ name: '  Flight ', ...pair });
    expect(ngExtension(cfg)).toBe('.cfg');
    expect(cfg.file).toEqual(file);
    expect(openNg(cfg)).toEqual({ ...pair, name: 'Flight' });
    const raw = await saveNg({ name: 'Flight', data: ngExample() });
    expect(raw.file).toEqual(ngExample());
    expect(raw.slot).toBeUndefined();
    await expect(saveNg({ name: ' ', ...pair })).rejects.toThrow(/name/);
    await removeNg(cfg.id);
    expect((await listNg()).map(e => e.id)).toEqual([raw.id]);
  });
});
