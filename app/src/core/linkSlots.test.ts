import { describe, expect, it, vi } from 'vitest';
import { connectDemo, exclusive } from '../session';
import { withLinkSlots } from '../linkSlots';
import { runBus, runModifiers } from '../zlink';
import { runLink } from '../tlink';
import { linkDefaults } from './link';
import { MockStick } from './mock';
import { shiftFrame } from './busFrames';

const pair = () => Promise.all([connectDemo(false, undefined, 'gunfighter'), connectDemo(false, undefined, 'gnx')]);
const turn = () => new Promise(resolve => setTimeout(resolve, 0));
const active = (t: MockStick, slot: number) => { t.activeSlot = slot; t.report(); };

describe('links follow the verified primary profile', () => {
  it('skips older or shorter profiles and releases added listeners even on early errors', async () => {
    const s = await connectDemo();
    const t = s.transport as MockStick;
    active(t, 2);
    const input = vi.spyOn(t, 'onInput');
    const old = s.original.slice();
    old.set([0x9e, 0x21], 8);
    for (const original of [old, s.original.slice(0, 2048), s.original.slice(0, 1024)]) {
      await withLinkSlots({ ...s, original }, undefined, async signal => expect(signal.aborted).toBe(false));
    }
    expect(input).not.toHaveBeenCalled();
    const work = vi.fn();
    await expect(withLinkSlots(s, undefined, work)).rejects.toThrow('Target reported slot 2');
    expect(work).not.toHaveBeenCalled();
    expect(t.inputListeners).toBe(0);
  });

  it('refuses a source already running an alternate profile before any feature or output report', async () => {
    const [target, source] = await pair();
    const t = target.transport as MockStick, s = source.transport as MockStick;
    active(s, 3);
    const first = vi.spyOn(t, 'send'), second = vi.spyOn(s, 'send');
    const activate = vi.fn();
    await expect(runBus(target, source, vi.fn(), activate)).rejects.toThrow('Source reported slot 3');
    expect(activate).not.toHaveBeenCalled();
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    expect(t.busReports + s.busReports).toBe(0);
    expect(t.inputListeners + s.inputListeners).toBe(0);
  });

  it('remembers a switch during the second preflight even if it changes straight back', async () => {
    const [target, source] = await pair();
    const t = target.transport as MockStick, s = source.transport as MockStick;
    const activate = vi.fn();
    await expect(runBus(target, source, message => {
      if (message.startsWith('Checking the source')) { active(t, 2); active(t, 0); }
    }, activate)).rejects.toThrow('Target reported slot 2');
    expect(activate).not.toHaveBeenCalled();
    expect(t.busReports + s.busReports).toBe(0);
  });

  for (const side of ['Target', 'Source']) it('drops queued bus packets on a ' + side + ' switch and releases held shifts', async () => {
    const [target, source] = await pair();
    const t = target.transport as MockStick, s = source.transport as MockStick;
    t.demoShifts = 0x4102;
    let resume!: () => void;
    const send = vi.spyOn(t, 'sendBus').mockImplementationOnce(() => new Promise<void>(ok => { resume = ok; }));
    const back = vi.spyOn(s, 'sendBus');
    await expect(runBus(target, source, vi.fn(), async relay => {
      await expect(exclusive(source, vi.fn())).rejects.toThrow('Another operation');
      expect(s.busShifts).toBe(0x4102);
      s.report(); s.report();
      active(side === 'Target' ? t : s, 2);
      s.report(); resume();
      expect(relay.signal.aborted).toBe(true);
      return undefined;
    })).rejects.toThrow(side + ' reported slot 2');
    expect(send).toHaveBeenCalledOnce();
    expect(back.mock.calls.at(-1)?.[0]).toEqual(shiftFrame(0));
    expect(s.busShifts).toBe(0);
    expect(t.inputListeners + s.inputListeners).toBe(0);
    await expect(exclusive(source, async () => true)).resolves.toBe(true);
  });

  it('releases modifiers and refuses further updates in the same callback', async () => {
    const [, source] = await pair();
    const s = source.transport as MockStick;
    const send = vi.spyOn(s, 'sendBus');
    await expect(runModifiers(source, vi.fn(), async relay => {
      await turn();
      relay.update('keyboard', 1);
      active(s, 1);
      relay.update('switches', 2);
      expect(relay.signal.aborted).toBe(true);
      return undefined;
    })).rejects.toThrow('Target reported slot 1');
    expect(send.mock.calls.map(([frame]) => frame)).toEqual([0, 1, 0].map(shiftFrame));
    expect(s.inputListeners).toBe(0);
  });

  it('discards queued T-Link transitions but sends a final release', async () => {
    const target = await connectDemo(), t = target.transport as MockStick;
    const send = vi.spyOn(t, 'sendLink');
    await expect(runLink(target, linkDefaults(t.flash), vi.fn(), async (stream, signal) => {
      stream.set(1); stream.set(2);
      active(t, 7);
      stream.set(3); stream.heartbeat();
      expect(signal.aborted).toBe(true);
      return undefined;
    })).rejects.toThrow('Target reported slot 7');
    expect(send.mock.calls.map(([frame]) => frame[21])).toEqual([0, 1, 0]);
    expect(t.inputListeners).toBe(0);
  });
});
