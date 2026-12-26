import { describe, expect, it, vi } from 'vitest';
import { zipSync } from 'fflate';
import { HISTORY } from './firmware-history';
import { routeDrop } from './dropped';

const sample = (name: string, length = 4096) => new File([new Uint8Array(length)], name);

describe('opening groups from the home screen', () => {
  it('limits files before reading and keeps unrelated tools separate', async () => {
    const file = sample('Sample.bin');
    const read = vi.spyOn(file, 'arrayBuffer');
    await expect(routeDrop(Array(4097).fill(file))).rejects.toThrow('4,096');
    await expect(routeDrop([file, sample('curve.dtb')])).rejects.toThrow('detent database');
    await expect(routeDrop([sample('Button.CSV'), file])).rejects.toThrow('recordings');
    await expect(routeDrop([file, sample('board.vkb')])).rejects.toThrow('firmware files');
    expect(read).not.toHaveBeenCalled();
    expect(await routeDrop([sample('one.txt'), file])).toMatchObject({ target: 'library', input: { ignored: 1, files: [file] } });
    expect(await routeDrop([sample('A.cfg', 6208), sample('B.BIN', 6144)])).toMatchObject({
      target: 'v20Library', input: { mode: 'files', ignored: 0 }
    });
  });

  it('reads only a bounded header for unrelated ZIPs and defers actual validation', async () => {
    const zip = sample('Anything.zip', 300000);
    const read = vi.spyOn(zip, 'arrayBuffer'), slice = vi.spyOn(zip, 'slice');
    expect(await routeDrop([zip])).toMatchObject({ target: 'library', input: { mode: 'files' } });
    expect(read).not.toHaveBeenCalled();
    expect(slice).toHaveBeenCalledWith(0, 512);
    for (const text of ['library', 'v20-library']) {
      const contents = new TextEncoder().encode(JSON.stringify({ format: 'vkb-unleashed/' + text + '/1' }));
      const file = new File([zipSync({ 'library.json': contents }, { level: 0 }).slice()], 'example.zip');
      expect(await routeDrop([file])).toMatchObject({
        target: text === 'library' ? 'library' : 'v20Library', input: { mode: 'read', file }
      });
    }
  });

  it('uses known package names to open the read-only guide without granting any match', async () => {
    const packages = HISTORY.map(([path]) => sample(path.split('/').pop()!.toUpperCase(), 1));
    const read = vi.spyOn(packages[0], 'arrayBuffer');
    expect(await routeDrop(packages)).toEqual({ target: 'firmware' });
    expect(await routeDrop([packages[0]])).toEqual({ target: 'firmware' });
    expect(read).not.toHaveBeenCalled();
    expect(await routeDrop([sample('unknown.zip', HISTORY[0][1])])).toMatchObject({ target: 'library' });
  });
});
