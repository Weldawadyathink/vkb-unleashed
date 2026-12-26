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
    expect(knownFirmware).toHaveLength(286);
    expect(new Set(knownFirmware.map(m => m.digest)).size).toBe(knownFirmware.length);
    expect(searchFirmware('gladiator evo 2.20.C').map(m => m.title).sort()).toEqual(['Gladiator EVO', 'Gladiator EVO OTA']);
    expect(searchFirmware('STECS', 'Developer')).toHaveLength(2);
    expect(searchFirmware('_BlackBox_MK2_GF_MCG_ULT_v2_03_8 NG.vkb')).toHaveLength(1);
    expect(old).toHaveLength(50);
    const allowed = new Set(selectable.map(m => m.digest));
    const past = searchFirmware('', 'Historical image');
    const packages = searchFirmware('', 'Historical package');
    expect(past).toHaveLength(73);
    expect(packages).toHaveLength(51);
    for (const item of [...old, ...past, ...packages]) expect(allowed.has(item.digest)).toBe(false);
    for (const item of past) {
      const parent = packages.find(p => p.file === item.packageName);
      expect(parent?.members).toContain(item.file);
      expect(parent?.version).toBe(item.version);
    }
    for (const m of knownFirmware) {
      expect(firmwareIdentity(m.digest.toUpperCase(), m.size)).toEqual(m);
      expect(firmwareIdentity(m.digest, m.size + 1)).toBeUndefined();
      expect(searchFirmware(m.digest.slice(0, 16))).toEqual([m]);
    }
  });

  it('preserves older printed version labels and distinguishes a package from one image', () => {
    const search = (term: string) => searchFirmware(term, 'Historical image');
    expect(search('KingCobra 0.92b')).toMatchObject([{ title: 'KingCobra(I)', version: '0.92b' }]);
    expect(search('Gametrix ECS 1.11')).toMatchObject([{ file: 'v01_11.vkb', packageName: 'rud_v01_11.rar' }]);
    expect(search('TinyBox 1.59f')).toMatchObject([{ file: 'TinyBox_v1_59f.vkb' }]);
    expect(search('Gladiator 1.80.8')).toMatchObject([{ title: 'Gladiator VKB' }]);
    expect(search('CobraM5')).toHaveLength(3);
    expect(searchFirmware('BB_GF_MCG-U_v2_02_0.zip')[0].members).toHaveLength(4);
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

  const history = process.env.VKB_FIRMWARE_HISTORY;
  it.skipIf(!history)('recognizes all renamed historical packages and images and refuses recovery', async () => {
    const files = (await readdir(history!)).filter(f => /\.(vkb|zip|rar)$/i.test(f));
    expect(files).toHaveLength(124);
    const visited = new Set<string>();
    for (const file of files) {
      const data = new Uint8Array(await readFile(join(history!, file)));
      const input = new File([data], 'renamed.vkb');
      const [info] = await check([input]);
      expect(info.match?.source).toBe(file.endsWith('.vkb') ? 'Historical image' : 'Historical package');
      expect(info.match?.file).toBe(file);
      visited.add(info.digest);
      await expect(openFirmware(input)).rejects.toThrow('historical firmware');
      data[data.length - 1] ^= 1;
      expect((await check([new File([data], file)]))[0].match).toBeUndefined();
    }
    expect(visited.size).toBe(124);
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
