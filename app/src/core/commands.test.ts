import { describe, expect, it } from 'vitest';
import { rc4 } from './bytes';
import { parseUnits, reportSummary, shortFrame, waitForReply } from './commands';
import { MockStick } from './mock';
import { blockCrcOk, withFixedCrc } from './block';
import { physicalAxisBase } from './schema';
import { checkStick, connectDemo, sameConfig } from '../session';
import { calibrate, compareRam, enableStatistics, getUnits, inspectModule, maintenance, readSlot } from '../maintenance';

const noop = () => {};
describe('short controller commands', () => {
  it('matches vendor offsets excluding the report-ID byte, without accepting arbitrary actions', () => {
    const token = new MockStick().token;
    const b = shortFrame(token, 'statistics', 5);
    expect(b.length).toBe(128);
    expect([...b.slice(0, 4)]).toEqual([0xa5, 0x5a, 0x16, 0x05]);
    const payload = rc4(b.subarray(4, 124), b.subarray(0, 4));
    expect(payload.slice(83, 99)).toEqual(token);
    expect([...b.slice(124)]).toEqual([0, 0, 0, 0]);
    expect(() => shortFrame(token, 'axes', 0)).toThrow();
    expect(() => shortFrame(token, 'profile', 8)).toThrow();
    expect(() => shortFrame(token, 'defaults', 255)).toThrow();
    expect(() => shortFrame(new Uint8Array(15), 'restart')).toThrow();
    expect(() => shortFrame(token, 'statistics', 6)).toThrow();
  });
  it('bounds feature polling and ignores unrelated or stale acknowledgements', async () => {
    const t = new MockStick();
    await expect(waitForReply(t, [0x5a, 0xa5, 0x16, 5])).rejects.toThrow(/acknowledgement/);
    t.receive = async () => new Uint8Array([0x5a, 0xa5]);
    await expect(waitForReply(t, [0x5a])).rejects.toThrow(/Incomplete/);
  });
  it('summarizes nested descriptor bit counts without rounding individual fields', () => {
    const collections = [{ usagePage: 1, usage: 4, children: [{
      usagePage: 2, usage: 1, inputReports: [{ reportId: 1, items: [
        { reportSize: 1, reportCount: 2 }, { reportSize: 1, reportCount: 6 },
      ] }],
    }] }] as HIDCollectionInfo[];
    expect(reportSummary(collections)).toEqual([{ group: 2, usage: 1, kind: 'input', id: 1, bytes: 1, items: 2 }]);
  });
  it('reads RAM, service counters, packed units and the selected module without a write', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    expect(sameConfig(await compareRam(s), s.original)).toBe(true);
    await enableStatistics(s);
    expect(t.bus).toBe(true);
    expect(await getUnits(s)).toMatchObject([
      { index: 0, type: 2, axes: 1, buttons: 3, encoders: 0 }, { index: 1, type: 3, axes: 0, buttons: 3, encoders: 1 },
    ]);
    expect(() => parseUnits(new Uint8Array(76))).toThrow();
    expect(await inspectModule(s, 2)).toMatchObject({ slot: 2, buttons: 24, version: 0x1234 });
    expect(t.commands.at(-1)).toEqual({ name: 'units', arg: 0x22 });
    expect(t.writes).toBe(0);
  });
  it('skips the full units prefix, preserves gaps and decodes the last packed triple', () => {
    const data = new Uint8Array(80);
    data.fill(255, 0, 8);
    data.set([0xc5, 0xb9, 0xf5], 8 + 5 * 3);
    data.set([0xff, 0xff, 0xff], 77);
    const units = parseUnits(data);
    expect(units).toMatchObject([
      { index: 5, type: 5, axes: 6, buttons: 9, encoders: 2 },
      { index: 23, type: 63, axes: 7, buttons: 15, encoders: 3 },
    ]);
    data.fill(0);
    expect([...units[0].raw]).toEqual([0xc5, 0xb9, 0xf5]);
    expect(parseUnits(data)).toEqual([]);
  });
  it('restores slot zero after successful reads and when a slot is empty', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const incoming = s.original.slice();
    incoming[0x20c] ^= 0x10;
    t.slots.set(5, withFixedCrc(incoming));
    const stored = await readSlot(s, 5);
    expect(stored[0x20c]).toBe(incoming[0x20c]);
    expect(t.slot).toBe(0);
    await expect(readSlot(s, 1)).rejects.toThrow();
    expect(t.slot).toBe(0);
    expect(s.checked?.ok).toBe(true);
    expect(t.commands.map(c => c.arg)).toEqual([5, 0, 1, 0]);
  });
  it('keeps the lock during calibration, applies a selected mask and reads back after restart', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const res = await calibrate(s, { mask: 5, device: 1 }, async () => {
      expect(t.calibrating).toBe(true);
      await expect(checkStick(s)).rejects.toThrow(/operation/);
      return 'finish';
    }, noop);
    expect(res.changed).toBe(true);
    expect(t.commands.map(c => c.name)).toEqual(['profile', 'axes', 'start', 'finish']);
    expect(blockCrcOk(res.stored)).toBe(true);
    for (let i = 0; i < 8; i++) {
      const at = physicalAxisBase(i) + 4;
      expect(res.stored[at] !== s.original[at]).toBe(i === 0 || i === 2);
    }
  });
  it('cancels without writing and validates the mask before starting', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    await expect(calibrate(s, { mask: 0, device: 1 }, async () => 'finish', noop)).rejects.toThrow(/axis/);
    const r = await calibrate(s, { mask: 255, device: 2 }, async () => 'cancel', noop);
    expect(t.commands).toEqual([{ name: 'profile', arg: 0 }, { name: 'start', arg: 0 }, { name: 'cancel', arg: 2 }]);
    expect(t.calibrating).toBe(false);
    expect(r.changed).toBe(false);
    expect(s.checked?.ok).toBe(true);
  });
  it('refuses destructive actions on a stale session', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    t.flash[400] ^= 1; t.flash = withFixedCrc(t.flash);
    await expect(maintenance(s, 'defaults', noop)).rejects.toThrow(/changed/);
    expect(t.commands).toEqual([]);
  });
});
