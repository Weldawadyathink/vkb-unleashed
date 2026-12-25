import { describe, expect, it, vi } from 'vitest';
import { BusRelay, pairIssue, runBus } from '../zlink';
import { connectDemo } from '../session';
import { withFixedCrc } from './block';
import { BUS_INPUT, busInputId, busFrame, checkBusFrame, shiftFrame, shiftWord } from './busFrames';
import { demoBlock, MockStick } from './mock';
import { moduleBase, moduleSlot, moduleSummary } from './modules';
import { parsePid, receiverIssue, setupReceiver, setupSource, showAddress, sourceIssue, sourceMask } from './zlink';

const example = { pid: 0x2234, index: 2, first: 9, registers: 2, axes: 8, trim: true };
const pair = () => Promise.all([connectDemo(false, undefined, 'gunfighter'), connectDemo(false, undefined, 'gnx')]);

describe('virtual module configuration', () => {
  it('uses the USB PID as two decimal fields, preserving unrelated bits and slots', () => {
    expect(parsePid(' 0x2234 ')).toBe(example.pid);
    expect(parsePid('abcd')).toBe(0xabcd);
    expect(parsePid('234z')).toBe(0);
    expect(showAddress(example.pid)).toBe('34.52');
    const from = demoBlock(), original = from.slice();
    setupSource(from, example.pid, true, false);
    expect(sourceMask(from)).toBe(3);
    expect(from[0x13]).toBe(original[0x13] | 32);
    expect(from[0x1a]).toBe(original[0x1a] | 4);
    expect([...from.slice(0x32c, 0x32e)]).toEqual([52, 34]);
    expect(sourceIssue(from, 0x2234)).toBe('');
    expect(sourceIssue(from, 0x2235)).toContain('34.53');
    expect(sourceIssue(original, 0x2234)).toContain('Virtual bus');
    setupSource(from, example.pid, false, true);
    expect(sourceMask(from)).toBe(0x7f00);

    const to = demoBlock();
    setupReceiver(to, example);
    const at = moduleBase(2);
    expect(to.slice(0, at)).toEqual(original.slice(0, at));
    expect(to.slice(at + 16)).toEqual(original.slice(at + 16));
    expect(moduleSummary(to, 2)).toMatchObject({ type: 1, bus: 'Virtual', count: 2, axes: 8, start: 65, end: 80, address: '34.52' });
    expect(to[at + 2] >> 5).toBe(3);
    expect(moduleSlot(2, 3).map(field => field.read(to))).toEqual([3, 7]);
    expect(moduleSlot(2, 6).map(field => field.read(to))).toEqual([3, 1]);
    expect(moduleSlot(2, 7).map(field => field.read(to))).toEqual([3, 2]);
    expect(receiverIssue(to, 0x2234)).toBe('');
    expect(receiverIssue(to, 0x2235)).toContain('34.53');
    expect(() => setupReceiver(to, { ...example, index: 3 })).toThrow('already');
  });

  it('rejects overlapping, unsupported or out-of-range plans before mutation', () => {
    const b = demoBlock(), copy = b.slice();
    for (const change of [{ index: 0 }, { pid: 0 }, { pid: 65536 }, { registers: 9 }, { axes: 7 }, { axes: NaN },
      { first: 2 }, { first: 0 }, { registers: 0, axes: 0, trim: false }])
      expect(() => setupReceiver(b, { ...example, ...change })).toThrow();
    expect(b).toEqual(copy);
  });
});

describe('VKB-Link reports', () => {
  it('forwards only the submitted payload and never changes the input', () => {
    const d = Uint8Array.from({ length: 63 }, (_, i) => i + 1);
    const frame = busFrame(0x2234, d);
    checkBusFrame(frame);
    expect([...frame.slice(0, 4)]).toEqual([165, 10, 52, 34]);
    expect(frame.slice(4)).toEqual(d.slice(0, 59));
    expect(frame.length).toBe(63);
    expect(() => busFrame(0x2234, d.slice(1))).toThrow('size');
    expect(() => busFrame(65536, d)).toThrow('product ID');
    const bad = shiftFrame(0); bad[4] = 1;
    expect(() => checkBusFrame(bad)).toThrow();
    frame[1] = 9;
    expect(() => checkBusFrame(frame)).toThrow();
  });

  it('confines the 5922 exception to report 1 and copies only bytes 8–23', () => {
    const d = Uint8Array.from({ length: 63 }, (_, i) => i + 1);
    expect(busInputId(0x5922)).toBe(1);
    expect(busInputId(0x2259)).toBe(11);
    expect(() => busFrame(0x5922, d.slice(0, 23))).toThrow('report size');
    const frame = busFrame(0x5922, d);
    checkBusFrame(frame);
    expect([...frame.slice(0, 4)]).toEqual([165, 10, 0x22, 0x59]);
    expect(frame.slice(4, 20)).toEqual(d.slice(8, 24));
    expect(frame.subarray(20).some(Boolean)).toBe(false);
    frame[20] = 1;
    expect(() => checkBusFrame(frame)).toThrow('Invalid');
  });

  it('converts all 512 modifier combinations and rejects invalid tails', () => {
    const d = new Uint8Array(63);
    expect(shiftWord(d)).toBeUndefined();
    d[46] = 165;
    expect(shiftWord(d.slice(0, 47))).toBeUndefined();
    for (let i = 0; i < 512; i++) {
      d[44] = i; d[45] = (i & 256 ? 128 : 0) | 15;
      const w = shiftWord(d)!;
      expect(w).toBe((i & 3) | (i >> 2) << 8);
      const frame = shiftFrame(w);
      expect([...frame.slice(0, 4)]).toEqual([165, 13, i & 3, i >> 2]);
      checkBusFrame(frame);
    }
    expect(() => shiftFrame(4)).toThrow();
  });

  it('checks both stored profiles, routes in both directions, then releases on exit', async () => {
    const [to, from] = await pair();
    const a = to.transport as MockStick, b = from.transport as MockStick;
    expect(pairIssue(to, from)).toBe('');
    expect(pairIssue(to, to)).toContain('different');
    expect(pairIssue(to, { ...from, source: 'device' })).toContain('simulated');
    await runBus(to, from, vi.fn(), async relay => {
      expect(relay.received).toBe(1);
      a.demoShifts = 0x4103; a.report(); a.report();
      b.axes[0] = 1; b.report();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(b.busShifts).toBe(0x4103);
      expect(relay.replies).toBe(2);
      expect(a.lastBus?.slice(0, 7)).toEqual(Uint8Array.of(165, 10, 52, 34, 5, 255, 15));
      return undefined;
    });
    expect(b.busShifts).toBe(0);
    expect(a.writes + b.writes).toBe(0);
    const n = a.busReports;
    b.report(); expect(a.busReports).toBe(n);
    b.flash[0x60] ^= 1; b.flash = withFixedCrc(b.flash);
    await expect(runBus(to, from, vi.fn(), vi.fn())).rejects.toThrow('changed');
    expect(a.busReports).toBe(n);
  });

  it('stops a stalled output queue and detaches without sending the backlog', async () => {
    const [to, from] = await pair();
    const a = to.transport as MockStick, b = from.transport as MockStick;
    let resume!: () => void;
    const send = vi.fn(() => new Promise<void>(ok => { resume = ok; }));
    a.sendBus = send;
    const relay = new BusRelay(a, b, example.pid, 0);
    relay.start();
    for (let i = 0; i < 25; i++) b.report();
    expect(relay.signal.aborted).toBe(true);
    const stopped = relay.close();
    expect(stopped).toBe(relay.close());
    resume();
    await expect(stopped).rejects.toThrow('keep up');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('ignores non-bus input and fails closed on a broken packet', async () => {
    const to = new MockStick(), from = new MockStick();
    const off = vi.fn();
    from.onInput = on => { on(1, new Uint8Array(63)); on(BUS_INPUT, new Uint8Array(62)); return off; };
    const relay = new BusRelay(to, from, example.pid, 3);
    relay.start();
    await expect(relay.close()).rejects.toThrow('report size');
    expect(to.busReports).toBe(0);
    expect(off).toHaveBeenCalledOnce();
  });
});
