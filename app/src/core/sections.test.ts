import { describe, expect, it } from 'vitest';
import { slotStatus } from './activeSlot';
import { maintenance } from '../maintenance';
import { applyToStick, connectDemo, sameConfig } from '../session';
import { blockCrcOk, withFixedCrc } from './block';
import { requestSections, shortFrame } from './commands';
import { demoBlock, MockStick } from './mock';
import { changedSections, composeSections, firmwareMask, FULL_SELECTION, SECTION_NAMES } from './sections';
import { setGain } from './curve';
import { curveNumberAt, physicalAxisBase } from './schema';

const noop = () => {};
const edit = (b: Uint8Array, ...offsets: number[]) => {
  const d = b.slice();
  for (const n of offsets) d[n] ^= 0xff;
  return withFixedCrc(d);
};

describe('write scope', () => {
  it('partitions every non-header bit, even when global and lighting settings share a byte', () => {
    const b = demoBlock(), changed = b.slice();
    for (let i = 10; i < b.length; i++) changed[i] ^= 255;
    const all = withFixedCrc(changed);
    const delta = new Uint8Array(b.length);
    const counts = changedSections(b, all);
    for (let k = 0; k < SECTION_NAMES.length; k++) {
      const one = composeSections(b, all, 1 << k);
      expect(blockCrcOk(one)).toBe(true);
      let changedBytes = 0;
      for (let i = 10; i < b.length; i++) {
        const flip = b[i] ^ one[i];
        if (flip & delta[i]) throw new Error('Overlapping field at ' + i);
        delta[i] |= flip;
        if (flip) changedBytes++;
      }
      expect(changedBytes).toBe(counts[k]);
    }
    expect(delta.subarray(10).every(x => x === 255)).toBe(true);
    const lights = composeSections(b, all, 32);
    expect(lights[0x10] ^ b[0x10]).toBe(0x38);
    expect(lights[0x5e0] ^ b[0x5e0]).toBe(0x78);
    expect(sameConfig(composeSections(b, all, 0), b)).toBe(true);
    expect(sameConfig(composeSections(b, all, FULL_SELECTION), all)).toBe(true);
    expect(() => composeSections(b, all, -1)).toThrow(/Invalid/);
    expect(() => composeSections(b, edit(b, 2), 4)).toThrow(/model/);
  });

  it('keeps field groups, extended axes, detents and uninterpreted data separate', () => {
    const b = demoBlock();
    const fields = [0x65c, 0x61b, 0xbc, 0x20e, 0x335, 0x3c2, 0x312, 0x20, 0xb88, 0x780];
    const next = edit(b, ...fields);
    expect(changedSections(b, next)).toEqual(fields.map(() => 1));
    for (const [i, at] of fields.entries())
      expect(sameConfig(composeSections(b, next, 1 << i), edit(b, at))).toBe(true);
  });

  it('keeps unknown virtual layers out of the button group and the firmware mask', () => {
    const b = demoBlock(), extra = edit(b, 0x900, 0x9ff, 0xa00, 0xaff);
    const button = edit(b, 0x10c, 0x8ff), both = edit(extra, 0x10c, 0x8ff);
    expect(composeSections(b, both, 8)).toEqual(button);
    expect(composeSections(b, both, 1 << 9)).toEqual(extra);
    expect(firmwareMask(b, extra)).toBe(1 << 9);
  });

  it('a curve change keeps the enable bit without taking the anti-deadzone or calibration', () => {
    const b = demoBlock(), draft = b.slice();
    const physical = physicalAxisBase(0);
    draft[curveNumberAt(0) + 1] = 23;
    draft[physical + 3] ^= 4;
    setGain(draft, 0, 4, 64);
    const curves = composeSections(b, draft, 4);
    expect(curves[physical + 3] ^ b[physical + 3]).toBe(0x10);
    expect(curves[curveNumberAt(0) + 1]).toBe(b[curveNumberAt(0) + 1]);
    expect(firmwareMask(b, curves)).toBe(5);
    expect(firmwareMask(b, composeSections(b, draft, 2))).toBe(2);
    expect(changedSections(b, draft).slice(0, 3)).toEqual([1, 1, 2]);
  });

  it('uses bounded matching on the section acknowledgement, skipping unrelated status frames', async () => {
    const t = new MockStick();
    for (const bad of [0, 0.5, -1, 255, 256, NaN]) expect(() => shortFrame(t.token, 'sections', bad)).toThrow();
    const receive = t.receive.bind(t);
    let reads = 0;
    t.receive = async () => {
      if (++reads === 5) return receive();
      const status = new Uint8Array(128); status.set([0x5a, 0xa5, 0x88, 0]); return status;
    };
    await requestSections(t, t.token, 1);
    expect(reads).toBe(5);
    expect(t.commands).toEqual([{ name: 'sections', arg: 1 }]);
  });

  it('refuses excluded edits and automatic masks before enabling a partial transfer', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const d = edit(s.original, 0xbc, 0x10c);
    for (const n of [0, 4, 8, 0.5, 0x100]) await expect(applyToStick(s, d, noop, undefined, { mask: n })).rejects.toThrow(/mask/);
    await expect(applyToStick(s, d, noop, undefined, { confirmGame: async () => true, mask: 12 })).rejects.toThrow(/mask/);
    expect(t.commands).toEqual([]);
    expect(t.writes).toBe(0);
  });

  it('does not start a transfer after the running profile changes during mask confirmation', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const receive = t.receive.bind(t);
    t.receive = async () => {
      const data = await receive();
      if (t.sectionMask === 4) slotStatus(t).reported = 2;
      return data;
    };
    await expect(applyToStick(s, edit(s.original, 0xbc), noop, undefined, { mask: 4 })).rejects.toThrow(/Slot 2/);
    expect(t.writes).toBe(0);
    expect(s.maskPending).toBe(true);
    slotStatus(t).reported = 0;
    await expect(maintenance(s, 'defaults', noop)).rejects.toThrow(/section mask/);
  });

  it('does not continue flashing when the controller fails to confirm a section mask', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const receive = t.receive.bind(t);
    t.receive = async () => t.sectionMask === 4 ? new Uint8Array(128) : receive();
    const d = edit(s.original, 0xbc);
    await expect(applyToStick(s, d, noop, undefined, { mask: 4 })).rejects.toThrow(/acknowledgement/);
    expect(t.writes).toBe(0);
    expect(s.checked?.ok).toBe(false);
    expect(s.maskPending).toBe(true);
    await expect(applyToStick(s, d, noop)).rejects.toThrow(/mask/);
  });
});
