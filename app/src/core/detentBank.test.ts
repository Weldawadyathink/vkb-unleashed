import { describe, expect, it } from 'vitest';
import { BANK_CAPACITY, detentBank, newDetentBank, readBankSet, readTecsSet, renameBank, renameTecs,
  restoreTecsSet, storeBankSet, swapBankSets, tecsName } from './detentBank';

function sample() {
  const b = new Uint8Array(4096);
  b.set([9, 7, 3, 8, 1, 0x81, 0x32]);
  b[103] = 1;
  b.set(new TextEncoder().encode('Base 1'), 104);
  b.set(new TextEncoder().encode('Jet'), 120);
  b.set(new TextEncoder().encode('Cruise'), 136);
  b.set(new TextEncoder().encode('Space'), 1688);
  for (let i = 0; i < 4; i++) b.set([1 + i, 0x81, 0x0c, 0x0d, 97, 0xee, 0xa3, i], 1704 + i * 8);
  b[4095] = 0x39;
  return b;
}

describe('TECS eight-byte database', () => {
  it('reads explicit offsets through set 99 without treating the title as slot 100', () => {
    const b = sample(), base = detentBank(b);
    expect(base.name).toBe('Base 1');
    expect(base.used).toBe(4);
    expect(base.remaining).toBe(295);
    expect(base.sets).toHaveLength(99);
    expect(base.sets[0]).toMatchObject({ name: 'Jet', start: 1704, count: 1 });
    expect(base.sets[1]).toMatchObject({ name: 'Cruise', start: 1712, count: 2 });
    expect(base.sets[98]).toMatchObject({ name: 'Space', start: 1728, count: 1 });
    expect(readBankSet(b, 98).records).toEqual(b.slice(1728, 1736));
    expect(() => readBankSet(b, 99)).toThrow(/existing/);
  });

  it('replaces, inserts, swaps and clears without changing opaque flags, names or unindexed bytes', () => {
    const b = sample(), first = readBankSet(b, 0), second = readBankSet(b, 1), last = readBankSet(b, 98);
    const c = storeBankSet(b, 50, second);
    const d = swapBankSets(c, 0, 1);
    expect(d.slice(0, 7)).toEqual(Uint8Array.of(9, 7, 3, 8, 1, 0x82, 0x31));
    expect(readBankSet(d, 1)).toEqual(first);
    expect(readBankSet(d, 50)).toEqual(second);
    expect(readBankSet(d, 98)).toEqual(last);
    expect(d[4095]).toBe(0x39);
    const restored = storeBankSet(swapBankSets(d, 1, 0), 50);
    expect(restored).toEqual(b);
    expect(sample()).toEqual(b);
    b[1736] = 1;
    expect(() => storeBankSet(b, 0, second)).toThrow(/Unindexed/);
  });

  it('moves a database entry into exactly one set and its name, retaining complete eight-byte records', () => {
    const b = new Uint8Array(4096).fill(0x52);
    const set = readBankSet(sample(), 1);
    const next = restoreTecsSet(b, 4, set);
    expect(next.slice(0xbb0, 0xbc0)).toEqual(set.records);
    expect(next.slice(0xbc0, 0xbd8)).toEqual(new Uint8Array(24));
    expect(tecsName(next, 4)).toBe('Cruise');
    expect(readTecsSet(next, 4)).toEqual(set);
    next.forEach((v, i) => {
      if (!(i >= 0xbb0 && i < 0xbd8 || i >= 0x780 && i < 0x790) && v !== 0x52)
        throw new Error('Unexpected byte ' + i);
    });
    expect(() => restoreTecsSet(b, 5, set)).toThrow();
    expect(() => readTecsSet(b.slice(1), 0)).toThrow();
    renameTecs(next, 4, 'Fighters');
    expect(tecsName(next, 4)).toBe('Fighters');
    expect(next[0x790]).toBe(0x52);
  });

  it('keeps old text bytes unless renamed and refuses unsafe new names', () => {
    const b = sample(); b[136] = 0xf2;
    expect(detentBank(b).sets[1].name).toBe('�ruise');
    const next = renameBank(renameBank(b, 'Base 2'), 'New', 98);
    expect(next[136]).toBe(0xf2);
    expect(detentBank(next).sets[98].name).toBe('New');
    for (const bad of ['\n', 'a\0b', 'a'.repeat(16), 'あ'])
      expect(() => renameBank(b, bad, 0)).toThrow(/ASCII/);
  });

  it('validates counts, stops at 299 and supports reordering a completely full database', () => {
    const b = newDetentBank();
    b.fill(5, 5, 64); b[64] = 4;
    expect(detentBank(b).used).toBe(BANK_CAPACITY);
    const item = readBankSet(b, 0);
    expect(() => storeBankSet(b, 59, item)).toThrow(/full/);
    expect(readBankSet(swapBankSets(b, 59, 0), 59)).toEqual(item);
    for (const invalid of [b.slice(1), new Uint8Array(4097), b.slice().fill(6, 5, 6), b.slice().fill(5, 64, 65)])
      expect(() => detentBank(invalid)).toThrow();
    for (const n of [1, 7, 9, 48])
      expect(() => storeBankSet(b, 0, { ...item, records: new Uint8Array(n) })).toThrow();
  });
});

describe('TECS database boundaries', () => {
  it('never treats a .dtb as a .bin even when both files have exactly 4096 bytes', async () => {
    const { readProfile, withFixedCrc } = await import('./block');
    const { demoBlock } = await import('./mock');
    const { openDetentFile } = await import('./detentBank');
    await expect(readProfile(new File([withFixedCrc(demoBlock()).slice()], 'renamed.DTB'))).rejects.toThrow(/detent database/);
    await expect(openDetentFile(new File([sample()], 'wrong.bin'))).rejects.toThrow(/.dtb/);
    await expect(openDetentFile(new File([sample()], 'test.DTB'))).resolves.toEqual({ name: 'test.DTB', data: sample() });
  });

  it('handles the first and last 8-byte rows and refuses a six-byte stride or truncated data', async () => {
    const { detentControls, readDetent, setType } = await import('./detents');
    const b = new Uint8Array(4096);
    b.fill(5, 5, 64); b[64] = 4;
    for (const at of [1704, 4088]) {
      setType(b, at, 'dtb', 4, 6);
      detentControls(b, at, 'dtb').soft.write(b, 1);
      expect(readDetent(b, at, 'dtb')).toMatchObject({ type: 6, position: 90, width: 5, soft: true });
    }
    for (const at of [1696, 1710, 4090, 4096, -1, Infinity, 1704.5]) expect(() => readDetent(b, at, 'dtb')).toThrow();
    expect(() => readDetent(b.slice(0, 4095), 4088, 'dtb')).toThrow();
  });

  it('keeps a mixed pool and opaque flags intact across repeated changes in order', () => {
    let data = newDetentBank();
    for (let i = 0; i < 99; i++) {
      data[i + 5] = (i & 15) << 4;
      const label = new Uint8Array(16).fill(i + 1);
      const records = new Uint8Array((i % 6) * 8).fill(255 - i);
      data = storeBankSet(data, i, { label, records });
    }
    const before = data.slice();
    for (let i = 0; i < 99; i++) data = swapBankSets(data, i, (i * 17 + 5) % 99);
    for (let i = 98; i >= 0; i--) data = swapBankSets(data, i, (i * 17 + 5) % 99);
    expect(data).toEqual(before);
  });
});
