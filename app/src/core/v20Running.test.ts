import { describe, expect, it, vi } from 'vitest';
import { V20Peer } from '../../tests/v20Peer';
import { capabilities } from './metadata';
import { NgRead } from './v20Usb';

const info = capabilities({ values: { 12: 'V20', 15: 'MD-', 19: '#0185', 22: '00000000Glide' }, version: 0x220c });
const idle = () => {};
const temporary = { from: 0, slot: 2, mode: 'temporary' as const };
async function setup() {
  const t = new V20Peer();
  const read = await NgRead.read(t, info, 7, idle);
  return { t, read, check: () => read.runningProfile(t, info, idle) };
}

describe('V20 running profiles', () => {
  it('treats passive slot changes as a reason to recheck without granting switch approval', async () => {
    const { read, t, check } = await setup();
    read.observeRunning(t)?.();
    expect(read.running).toBeUndefined();
    expect(read.writeRefusal).toBe('');
    await check();
    t.running = 2;
    read.observeRunning(t)?.();
    expect(read.running).toBeUndefined();
    expect(read.writeRefusal).toMatch(/unconfirmed/);
    t.running = 0;
    read.observeRunning(t)?.();
    expect(read.writeRefusal).toMatch(/unconfirmed/);
    await expect(read.runningProfile(t, info, idle, temporary)).rejects.toThrow(/Check the active/);
    expect(t.activations).toEqual([]);
    await check();
    expect(read.writeRefusal).toBe('');
  });

  it('switches without uploading settings or touching the chosen transfer slot', async () => {
    const { read, t, check } = await setup(), baseline = read.original;
    expect(read.running).toBeUndefined();
    expect(read.profileName(2)).toBe('Glide');
    expect(await check()).toBe(0);
    expect(await read.runningProfile(t, info, idle, temporary)).toBe(2);
    expect(read.writeRefusal).toMatch(/Slot 2 is active/);
    expect(read.canRestart).toBe(false);
    expect(await read.runningProfile(t, info, idle, { ...temporary, from: 2 })).toBe(2);
    expect(await read.runningProfile(t, info, idle, { from: 2, slot: 0, mode: 'active' })).toBe(0);
    expect(read.writeRefusal).toBe('');
    expect(read.attempted).toBe(false);
    expect(read.slot).toBe(7);
    expect(read.original).toEqual(baseline);
    expect(t.activations).toEqual([0x52, 0xa0]);
    expect(t.selected).toEqual([7, 0]);
    expect(t.writes).toEqual([]);
  });

  it('requires explicit single-device mode, known inventory and a checked starting slot', async () => {
    const { read, t, check } = await setup();
    const run = (slot: number) => read.runningProfile(t, info, idle, { ...temporary, slot });
    await expect(run(2)).rejects.toThrow(/Check the active/);
    await check();
    for (const slot of [-1, 1, 1.7, 8, NaN]) await expect(run(slot)).rejects.toThrow(/occupied/);
    for (const extra of [{ multiDevice: undefined }, { multiDevice: true }, { slots: 1 }, { slots: 4 }]) {
      const other = { ...info, ...extra };
      const limited = await NgRead.read(t, other, extra.slots === 4 ? 2 : 0, idle);
      expect(limited.switchRefusal).not.toBe('');
      await expect(limited.runningProfile(t, other, idle, temporary)).rejects.toThrow();
    }
    t.running = 3;
    await expect(check()).rejects.toThrow(/missing from the USB inventory/);
    expect(read.running).toBeUndefined();
    expect(t.activations).toEqual([]);
  });

  it('rejects different hardware and stale profile changes before a switch', async () => {
    const { read, t, check } = await setup();
    await check();
    await expect(read.runningProfile(t, { ...info, slots: 3 }, idle, temporary)).rejects.toThrow(/USB details/);
    t.unit[2]++;
    await expect(read.runningProfile(t, info, idle, temporary)).rejects.toThrow(/different controller/);
    t.unit[2]--;
    t.running = 7;
    await expect(read.runningProfile(t, info, idle, temporary)).rejects.toThrow(/profile changed/);
    t.running = 0;
    await check();
    let samples = 0;
    const observe = t.onInput.bind(t);
    t.onInput = fn => { if (++samples === 2) t.running = 2; return observe(fn); };
    await expect(read.runningProfile(t, info, idle, temporary)).rejects.toThrow(/No switch was sent/);
    expect(t.activations).toEqual([]);
  });

  it('requires a new marked report after the command and recovers with an explicit check', async () => {
    const { read, t, check } = await setup();
    await check();
    t.onActivation = () => { t.running = 0; };
    vi.useFakeTimers();
    try {
      const outcome = expect(read.runningProfile(t, info, idle, temporary)).rejects.toThrow(/did not confirm/);
      await vi.advanceTimersByTimeAsync(4100);
      await outcome;
      expect(t.activations).toEqual([0x52]);
      expect(read.running).toBeUndefined();
      expect(read.writeRefusal).toMatch(/unconfirmed/);
      await expect(read.runningProfile(t, info, idle, temporary)).rejects.toThrow(/Check the active/);
    } finally { vi.useRealTimers(); }
    expect(await check()).toBe(0);
    expect(read.writeRefusal).toBe('');
  });

  it('stops between complete records if another profile becomes active after a shared write', async () => {
    const { read, t } = await setup();
    const draft = read.original;
    draft[29] = 100;
    draft[3072 + 419] = 62;
    const observe = t.onInput.bind(t);
    t.onInput = fn => {
      if (t.writes.length) t.running = 7;
      return observe(fn);
    };
    await expect(read.write(t, info, draft, async () => {}, idle)).rejects.toThrow(/incomplete.*Slot 7/);
    expect(t.writes).toEqual([0]);
    expect(t.slot).toBe(0);
    expect(t.sentFrames).toBe(25);
    expect(read.canRestart || read.canCompare).toBe(false);
  });

  it('blocks a write when the controller changes running profiles during the backup', async () => {
    const { read, t, check } = await setup();
    const draft = read.original;
    draft[3072 + 419] = 123;
    await expect(read.write(t, info, draft, async () => { t.running = 2; }, idle)).rejects.toThrow(/Slot 2/);
    expect(t.writes).toEqual([]);
    expect(t.slot).toBe(0);
    expect(read.attempted).toBe(false);
    await expect(read.restart(t, info, idle)).rejects.toThrow(/Slot 2/);
    t.running = 0;
    await check();
    await read.write(t, info, draft, async () => {}, idle);
    await expect(check()).rejects.toThrow(/again/);
  });
});
