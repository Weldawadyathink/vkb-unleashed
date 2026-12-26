import { describe, expect, it, vi } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEVELOPER_MODELS, MODELS, openFirmware } from './firmware';
import { checkFirmware, firmwareIdentity, knownFirmware, searchFirmware } from './firmwareCheck';

const check = (files: File[]) => checkFirmware(files, new AbortController().signal);
describe('firmware identification without a controller', () => {
  it('identifies every catalog digest and version and keeps experimental V20 images separate', () => {
    const selectable = [...MODELS, ...DEVELOPER_MODELS];
    const old = searchFirmware('', 'V20 testing');
    expect(new Set(knownFirmware.map(m => m.digest)).size).toBe(162);
    expect(searchFirmware('gladiator evo 2.20.C').map(m => m.title).sort()).toEqual(['Gladiator EVO', 'Gladiator EVO OTA']);
    expect(searchFirmware('STECS', 'Developer')).toHaveLength(2);
    expect(searchFirmware('_BlackBox_MK2_GF_MCG_ULT_v2_03_8 NG.vkb')).toHaveLength(1);
    expect(old).toHaveLength(50);
    const allowed = new Set(selectable.map(m => m.digest));
    for (const item of old) expect(allowed.has(item.digest)).toBe(false);
    for (const m of knownFirmware) {
      expect(firmwareIdentity(m.digest.toUpperCase(), m.size)).toEqual(m);
      expect(firmwareIdentity(m.digest, m.size + 1)).toBeUndefined();
      expect(searchFirmware(m.digest.slice(0, 16))).toEqual([m]);
    }
  });

  it('does not trust a matching filename, reports duplicates and continues past unreadable files', async () => {
    const knownName = new File(['wrong'], MODELS[0].file);
    const denied = new File(['x'], 'denied.vkb');
    vi.spyOn(denied, 'arrayBuffer').mockRejectedValue(new Error('private path'));
    const results = await check([knownName, new File([], 'blank.zip'), denied, new File(['wrong'], 'other.vkb')]);
    expect(results.map(r => r.match)).toEqual([undefined, undefined, undefined, undefined]);
    expect(results[0].error).toContain('No catalog match');
    expect(results[1].error).toContain('Empty');
    expect(results[2].error).not.toContain('private');
    expect(results[3].duplicate).toBe(1);
  });

  it('bounds work and honours cancellation between files', async () => {
    const cancel = new AbortController();
    const file = new File(['a'], 'a.vkb');
    const read = vi.spyOn(file, 'arrayBuffer');
    await expect(check(Array(193).fill(file))).rejects.toThrow('192');
    const huge = new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'huge.zip');
    const big = vi.spyOn(huge, 'arrayBuffer');
    expect((await check([huge]))[0].error).toContain('Larger');
    await expect(check([file, huge, huge, huge, huge])).rejects.toThrow('32 MB');
    expect(big).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    const op = checkFirmware([file, file], cancel.signal);
    cancel.abort();
    await expect(op).rejects.toMatchObject({ name: 'AbortError' });
    expect(read).toHaveBeenCalledOnce();
  });

  const folder = process.env.VKB_FIRMWARE_NG;
  it.skipIf(!folder)('recognizes all archived inputs under unrelated names and refuses to install them', async () => {
    const paths = (await readdir(folder!, { recursive: true })).filter(f => f.endsWith('.vkb'));
    expect(paths).toHaveLength(50);
    const visited = new Set<string>();
    for (const file of paths) {
      const input = new File([new Uint8Array(await readFile(join(folder!, file)))], 'renamed.vkb');
      const [info] = await check([input]);
      expect(info.match?.source).toBe('V20 testing');
      expect(file.endsWith(info.match!.file)).toBe(true);
      visited.add(info.digest);
      await expect(openFirmware(input)).rejects.toThrow('archived V20');
    }
    expect(visited.size).toBe(50);
  });
});
