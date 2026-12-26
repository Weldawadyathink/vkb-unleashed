import { describe, expect, it, vi } from 'vitest';
import { initialRead, inspectLegacy, preflight, readDevice } from '../session';
import { BLOCK_SIZE, CLASSIC_SIZE, XT_SIZE, blockCrcOk, firmwareWord, loadBlockFile } from './block';
import { demoBlock, MockStick } from './mock';

function controller(size: number) {
  const block = demoBlock().slice(0, size);
  if (size === CLASSIC_SIZE) {
    block.set([0x3a, 0x2b, 0x0f, 0xff]);
    block.set([0x08, 0x18], 8);
  }
  const t = new MockStick({ block });
  t.flash[4] ^= 1;
  return t;
}

describe.each([CLASSIC_SIZE, XT_SIZE])('limited legacy capture at %i bytes', size => {
  it('verifies both transfers, closes off live access and preserves the untouched bytes', async () => {
    const t = controller(size), before = t.flash.slice();
    const send = vi.spyOn(t, 'send');
    const result = await initialRead(t, size, firmwareWord(before), true);
    expect(result).toEqual({ raw: before });
    expect(send.mock.calls.map(([frame]) => frame[1])).toEqual([0xcb, 0xc2, 0xc2, 0xcb, 0xc2, 0xc2]);
    const s = inspectLegacy({ name: 'Legacy', raw: result.raw! });
    expect(s.source).toBe('file');
    expect(s.transport).toBeUndefined();
    expect(s.unit).toBeUndefined();
    expect(s.checked).toBeUndefined();
    expect(s.unverifiedRead).toEqual(before);
    expect(blockCrcOk(s.original)).toBe(true);
    expect(s.original.slice(8)).toEqual(before.slice(8));
    s.original[23] ^= 1;
    expect(s.unverifiedRead).toEqual(before);
    expect(t.flash).toEqual(before);
    expect(() => loadBlockFile(before)).toThrow();
    await expect(preflight(s)).rejects.toThrow(/No controller/);
    expect(t.commands).toEqual([]);
    expect(t.writes).toBe(0);
  });
  it('keeps all ordinary reads strict and refuses incompatible types and versions', async () => {
    const t = controller(size);
    await expect(readDevice(t, undefined, { size })).rejects.toThrow(/checksum/);
    await expect(initialRead(t, size)).rejects.toThrow(/checksum/);
    await expect(initialRead(t, size, 0x3211, true)).rejects.toThrow(/disagree/);
    t.flash[2] = 0;
    await expect(initialRead(t, size, undefined, true)).rejects.toThrow(/checksum/);
    t.flash.fill(255);
    await expect(initialRead(t, size, undefined, true)).rejects.toThrow(/checksum/);
    const verified = new MockStick({ block: demoBlock().slice(0, size) });
    expect((await initialRead(verified, size, undefined, true)).block).toEqual(verified.flash);
  });
  it.each(['bytes', 'checksum bytes', 'identity', 'transport'])('refuses a difference in %s during the second transfer', async fault => {
    const t = controller(size);
    const send = t.send.bind(t), receive = t.receive.bind(t);
    let count = 0;
    vi.spyOn(t, 'send').mockImplementation(async frame => {
      if (frame[1] === 0xcb && ++count === 2) {
        if (fault === 'bytes') t.flash[100] ^= 1;
        if (fault === 'checksum bytes') t.flash[4] ^= 1;
        if (fault === 'identity') t.token[0] ^= 1;
      }
      return send(frame);
    });
    vi.spyOn(t, 'receive').mockImplementation(async () => {
      const f = await receive();
      if (count === 2 && fault === 'transport' && f[1] === 0xc2) f[11] ^= 1;
      return f;
    });
    await expect(initialRead(t, size, undefined, true)).rejects.toThrow(fault === 'identity' ? /different physical/ :
      fault === 'transport' ? /CRC-16/ : /two legacy reads differ/);
    expect(t.writes).toBe(0);
    expect(t.commands).toEqual([]);
  });
});

it('does not offer the inspection path for a damaged XT2 read', async () => {
  const t = controller(BLOCK_SIZE);
  await expect(initialRead(t, BLOCK_SIZE, undefined, true)).rejects.toThrow(/checksum/);
});
