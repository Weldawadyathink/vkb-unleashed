import { describe, expect, it, vi } from 'vitest';
import { activeRestriction, observeSlot, slotStatus, waitForSlot } from './activeSlot';
import { shortFrame } from './commands';
import { parseInput, reportedSlot } from './input';
import { capabilities } from './metadata';
import { MockStick } from './mock';
import { connectDemo, preflight } from '../session';
import { calibrate, maintenance } from '../maintenance';
import { checkActiveSlot, readSlot, switchRefusal, switchSlot } from '../slots';
import { readMetadata } from '../usbMetadata';

const idle = () => {};
async function setup() {
  const s = await connectDemo(), t = s.transport as MockStick;
  await readMetadata(s, 'info');
  return { s, t };
}

describe('onboard profile activation', () => {
  it('requires a marked joystick report and ignores unrelated shift and status bits', () => {
    const data = new Uint8Array(63);
    expect(reportedSlot(data)).toBeUndefined();
    data[46] = 165;
    for (let slot = 0; slot < 8; slot++) {
      data[45] = slot | 0xb0;
      expect(reportedSlot(data)).toBe(slot);
      expect(parseInput(data, 1)).toMatchObject({ activeSlot: slot, subShifts: [7] });
    }
    data[45] = 15;
    expect(reportedSlot(data)).toBeUndefined();
    expect(reportedSlot(data.slice(0, 47))).toBeUndefined();
  });

  it('only accepts slot indices and the two switch modes for command 17', () => {
    const { token } = new MockStick();
    for (let i = 0; i < 256; i++) {
      if ((i & 15) < 8 && [0, 5, 10].includes(i >> 4))
        expect([...shortFrame(token, 'profile', i).slice(0, 4)]).toEqual([165, 90, 23, i]);
      else expect(() => shortFrame(token, 'profile', i)).toThrow();
    }
  });

  it('refuses missing inventories, unknown or multi-device modes, and unoccupied slots', async () => {
    const { s, t } = await setup();
    const inventory = s.capability!;
    expect(switchRefusal(s, 2)).toBe('');
    for (const slot of [1, 8, -1, 2.2, NaN]) expect(switchRefusal(s, slot)).toMatch(/occupied/);
    for (const extra of [{ 13: '', 15: 'Status MD+!' }, { 13: 'Multidevice #1/2', 15: 'MD-' }]) {
      s.capability = capabilities({ values: { 12: 'XT2', 19: '#0105', ...extra }, version: 0 });
      await expect(switchSlot(s, 2, 'temporary', idle)).rejects.toThrow('MultiDevice');
    }
    for (const text of ['Unknown', 'MD?', 'CMD-', 'MD-Debug', '', '   ']) {
      s.capability = capabilities({ values: { 12: 'XT2', 19: '#0105', 15: text }, version: 0 });
      expect(switchRefusal(s, 2)).toContain('single-device');
    }
    s.capability = { ...inventory, multiDevice: undefined };
    expect(switchRefusal(s, 2)).toContain('single-device');
    s.capability = undefined;
    expect(switchRefusal(s, 2)).toContain('inventory');
    expect(t.commands).toEqual([]);
  });

  it('blocks both switch modes during an interrupted calibration without touching the transport', async () => {
    const { s, t } = await setup();
    const send = vi.spyOn(t, 'send');
    s.calibrationPending = true;
    for (const mode of ['temporary', 'active'] as const)
      await expect(switchSlot(s, 2, mode, idle)).rejects.toThrow(/Calibration was interrupted/);
    expect(send).not.toHaveBeenCalled();
  });

  it('stops a calibration when a hardware profile switch arrives during the movement step', async () => {
    const { s, t } = await setup();
    const off = observeSlot(t, idle);
    try {
      await expect(calibrate(s, { mask: 255, device: 1 }, async () => {
        t.activeSlot = 2;
        t.report();
        return 'finish';
      }, idle)).rejects.toThrow(/Slot 2 is active/);
      expect(s.calibrationPending).toBe(true);
      expect(t.commands.map(c => c.name)).toEqual(['profile', 'start']);
    } finally { off?.(); }
  });

  it('checks the active profile again after a recovery backup', async () => {
    const { s, t } = await setup();
    await expect(maintenance(s, 'defaults', message => {
      if (message.includes('backup archive')) slotStatus(t).reported = 2;
    })).rejects.toThrow(/Slot 2 is active/);
    expect(t.commands.every(c => c.name === 'profile')).toBe(true);
    expect(t.slots.has(2)).toBe(true);
  });

  it('switches both ways without touching the read/write selector or uploading any settings', async () => {
    const { s, t } = await setup(), before = t.flash.slice();
    const onChange = vi.fn();
    const off = observeSlot(t, onChange);
    try {
      expect(await switchSlot(s, 0, 'temporary', idle)).toBe(false);
      expect(await switchSlot(s, 2, 'temporary', idle)).toBe(true);
      t.report(); t.report();
      expect(onChange).toHaveBeenCalledTimes(2);
      expect(t.slot).toBe(0);
      expect(t.activeSlot).toBe(2);
      expect(activeRestriction(t)).toContain('Slot 2');
      await expect(preflight(s)).rejects.toThrow('slot 0');
      await expect(readSlot(s, 2)).rejects.toThrow('slot 0');
      expect(await switchSlot(s, 2, 'active', idle)).toBe(true);
      expect(t.startupSlot).toBe(2);
      expect(await switchSlot(s, 0, 'active', idle)).toBe(true);
      expect(t.startupSlot).toBe(0);
      expect(activeRestriction(t)).toBe('');
      expect(t.commands.map(c => c.arg)).toEqual([0x52, 0xa2, 0xa0]);
      expect(t.writes).toBe(0);
      expect(t.flash).toEqual(before);
    } finally { off?.(); }
  });

  it('does not clear an uncertain switch because a late unchanged report arrived', async () => {
    const { s, t } = await setup();
    const send = t.send.bind(t);
    t.send = async d => { if (d[1] === 0x5a) throw new Error('Disconnected'); await send(d); };
    await expect(switchSlot(s, 2, 'temporary', idle)).rejects.toThrow('Disconnected');
    expect(switchRefusal(s, 2)).toContain('Check');
    await expect(preflight(s)).rejects.toThrow('unconfirmed');
    const off = observeSlot(t, vi.fn());
    try {
      expect(activeRestriction(t)).toContain('unconfirmed');
      expect(await checkActiveSlot(s)).toBe(0);
      expect(slotStatus(t)).toMatchObject({ reported: 0, uncertain: false });
      expect(activeRestriction(t)).toBe('');
    } finally { off?.(); }
  });

  it('times out on wrong or stale status and releases input subscriptions', async () => {
    const { t } = await setup();
    const off = vi.fn();
    t.onInput = on => {
      const d = new Uint8Array(63); d[46] = 165; d[45] = 2;
      on(8, d); d[45] = 0; on(1, d); return off;
    };
    await expect(waitForSlot(t, 2, 5)).rejects.toThrow('did not confirm');
    expect(off).toHaveBeenCalledOnce();
  });
});
