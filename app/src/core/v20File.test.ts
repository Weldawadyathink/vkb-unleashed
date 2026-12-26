import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { cfgHeaderTail, isPairFile, loadBlockFile } from './block';
import { crc32Stm32 } from './bytes';
import { openPair } from './v20';
import { readNgFile, writeNgFile } from './v20File';

describe('V20 file container', () => {
  it('matches an independent Python vkblib fixture and round-trips the entire container', async () => {
    const pair = Uint8Array.from({ length: 6144 }, (_, i) => (i * 7 + 11) & 255);
    pair.set([0x46, 4, 0x20, 128, 17, 0x25, 2, 0xa0], 3);
    pair[3081] = 3;
    const original = pair.slice();
    const file = writeNgFile(pair);
    expect(pair).toEqual(original);
    expect(createHash('sha256').update(file).digest('hex')).toBe('063e1ea2db7bcbcd658d6fc538a92395825b314e9b7d35495d967b220805553b');
    expect(file.length).toBe(6208);
    const raw = new File([file.slice()], 'device.CFG');
    expect(isPairFile(raw)).toBe(true);
    const backup = await openPair(new File([file.slice()], 'device.cfg.BAK'));
    expect(writeNgFile(backup.data, backup.header)).toEqual(file);
    const { header, data } = await openPair(raw);
    expect(data.subarray(4)).toEqual(pair.subarray(4));
    expect(writeNgFile(data, header)).toEqual(file);
    expect(() => loadBlockFile(file)).toThrow(/1024/);
    const padded = new Uint8Array(6215); padded.set(file, 3);
    expect(readNgFile(padded.subarray(3, 6211)).data).toEqual(data);
  });

  it('checks both checksums, metadata and length, and carries forward reserved header bytes', () => {
    const file = writeNgFile(ngExample());
    for (const i of [0, 4, 8, 15, 16, 19, 63, 64, 67, 68, 3136, 6207]) {
      const bad = file.slice(); bad[i] ^= 8;
      expect(() => readNgFile(bad)).toThrow(/header|checksum/);
    }
    expect(() => writeNgFile(new Uint8Array(4096))).toThrow(/two complete/);
    expect(() => readNgFile(file.slice(64))).toThrow(/6,208/);
    const altered = (at: number) => {
      const copy = file.slice();
      const { header } = readNgFile(copy);
      header[at] ^= 1;
      new DataView(header.buffer).setUint32(0, ~crc32Stm32(header.subarray(4)), true);
      copy.set(header.subarray(0, 16));
      copy.set(cfgHeaderTail(header.subarray(16)), 16);
      return copy;
    };
    expect(() => readNgFile(altered(16))).toThrow(/record size/);
    for (const offset of [18, 21, 22, 24, 26]) expect(() => readNgFile(altered(offset))).toThrow(/disagree/);
    const original = altered(48);
    const { data, header } = readNgFile(original);
    expect(writeNgFile(data, header)).toEqual(original);
    data[4028] ^= 5;
    const decoded = readNgFile(writeNgFile(data, header));
    expect(decoded.header[48]).toBe(254);
    expect(decoded.data.subarray(4)).toEqual(data.subarray(4));
  });

  it('does not reinterpret a damaged container or read mismatched files', async () => {
    const arrayBuffer = vi.fn();
    for (const [name, size] of [['test.bin', 6208], ['test.cfg', 6144], ['test.bak', 6144], ['test.cfg', 6209], ['test.zip', 6208]])
      await expect(openPair({ name, size, arrayBuffer } as unknown as File)).rejects.toThrow(/Choose/);
    expect(arrayBuffer).not.toHaveBeenCalled();
    const empty = ngExample(); empty.fill(0, 0, 3072);
    await expect(openPair(new File([writeNgFile(empty).slice()], 'blank.cfg'))).rejects.toThrow(/empty/);
    const duplicate = ngExample(); duplicate.copyWithin(0, 3072);
    await expect(openPair(new File([writeNgFile(duplicate).slice()], 'duplicate.cfg'))).rejects.toThrow(/identical/);
    const file = writeNgFile(ngExample());
    file[file.length - 1] ^= 4;
    for (const name of ['bad.cfg', 'bad.bak'])
      await expect(openPair(new File([file.slice()], name))).rejects.toThrow(/checksum/);
  });
});
