import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkStick, connectDemo } from '../session';
import { runLink } from '../tlink';
import { checkLinkFrame, linkDefaults, linkFrame, linkLine, LinkStream, linkUnsupported, padButtons, sourceButtons, validateLink } from './link';
import { demoBlock, MockStick } from './mock';
import { WebHidTransport } from './webhid';

afterEach(() => vi.unstubAllGlobals());

describe('T-Link virtual buttons', () => {
  it('places virtual bits inside a 40-byte state payload and pads the 63-byte report', () => {
    const c = linkDefaults(demoBlock());
    c.register = 2; c.routes[1].target = 120;
    const frame = linkFrame(c, 3);
    expect([...frame.slice(0, 4)]).toEqual([165, 9, 0, 0]);
    expect(frame[21]).toBe(1);
    expect(frame[35]).toBe(128);
    expect(frame.filter(Boolean)).toHaveLength(4);
    expect(frame).toHaveLength(63);
    checkLinkFrame(frame);
    frame[36] = 1;
    expect(() => checkLinkFrame(frame)).toThrow();
    c.register = 3;
    expect(() => linkFrame(c, 3)).toThrow();
    expect(() => linkLine(0, 1)).toThrow();
    expect(() => linkLine(17, 1)).toThrow();
    c.routes[1].target = 1;
    expect(() => validateLink(c)).toThrow(/distinct/);
    c.routes[1].source = 'off';
    expect(linkFrame(c, 2).filter(Boolean)).toHaveLength(2);
  });

  it('checks availability and uses output report 0x58 on the correct WebHID interface', async () => {
    vi.stubGlobal('navigator', { hid: new EventTarget() });
    const sendReport = vi.fn(async () => {}), sendFeatureReport = vi.fn();
    const d = { opened: true, close: async () => {}, collections: [{ children: [{ outputReports: [{ reportId: 88, items: [{ reportSize: 8, reportCount: 63 }] }] }] }], sendReport, sendFeatureReport } as unknown as HIDDevice;
    const t = new WebHidTransport(d), b = demoBlock();
    expect(linkUnsupported(b, t)).toBe('');
    const frame = linkFrame(linkDefaults(b), 1);
    await t.sendLink(frame);
    expect(sendReport).toHaveBeenCalledWith(0x58, frame);
    expect(sendFeatureReport).not.toHaveBeenCalled();
    await expect(t.sendLink(new Uint8Array(63))).rejects.toThrow();
    const old = b.slice(); old.set([0, 0x21], 8);
    expect(linkUnsupported(old, t)).toContain('2.10.1');
    for (const items of [undefined, [], [{ reportSize: 8, reportCount: 64 }], [{ reportSize: 1, reportCount: 503 }]]) {
      const other = new WebHidTransport({ collections: [{ outputReports: [{ reportId: 88, items }] }] } as unknown as HIDDevice);
      expect(linkUnsupported(b, other)).toContain('0x58');
      await expect(other.sendLink(frame)).rejects.toThrow(/unavailable/);
      await other.close();
    }
    await t.close();
  });

  it('maps input from a second VKB device or gamepad and rejects truncated source records', () => {
    const c = linkDefaults(demoBlock()), inputs = new Uint8Array(32);
    c.routes[0].source = 'vkb'; c.routes[0].input = 128;
    c.routes[1].source = 'pad'; c.routes[1].input = 3;
    inputs[31] = 128;
    expect(sourceButtons(c, inputs)).toBe(1);
    expect(padButtons(c, { buttons: [{}, {}, { pressed: true }] } as unknown as Gamepad)).toBe(2);
    expect(() => padButtons(c, { buttons: [] } as unknown as Gamepad)).toThrow();
    expect(() => sourceButtons(c, inputs.slice(1))).toThrow();
  });

  it('suppresses duplicate states without dropping fast taps and stops with a final release', async () => {
    const c = linkDefaults(demoBlock());
    const states: number[] = [];
    const s = new LinkStream(c, async frame => { states.push(frame[21]); }, () => {});
    s.set(1); s.set(1); s.set(2); s.set(3); s.set(0);
    for (let i = 0; i < 10; i++) await Promise.resolve();
    s.heartbeat(); s.heartbeat();
    await s.close(); await s.close(); s.set(1); s.heartbeat();
    expect(states).toEqual([1, 2, 3, 0, 0, 0]);
  });

  it('bounds a stalled queue and discards pending presses when stopping', async () => {
    const c = linkDefaults(demoBlock()), fail = vi.fn(), events: number[] = [];
    let resolve!: () => void;
    const write = new Promise<void>(r => { resolve = r; });
    const s = new LinkStream(c, async f => { events.push(f[21]); if (events.length === 1) await write; }, fail);
    for (let i = 0; i < 100; i++) s.set(1 + (i % 2));
    expect(fail).toHaveBeenCalledTimes(1);
    const done = s.close();
    expect(events).toEqual([1]); resolve();
    await done; expect(events).toEqual([1, 0]);
  });

  it('isolates the target session and releases a held button if the input source disappears', async () => {
    const session = await connectDemo();
    const t = session.transport as MockStick;
    const config = linkDefaults(t.flash);
    await expect(runLink(session, config, vi.fn(), async stream => {
      stream.set(3);
      expect(t.linked[1]).toBe(3);
      await expect(checkStick(session)).rejects.toThrow('Another operation');
      return 'Input disconnected';
    })).rejects.toThrow('Input disconnected');
    expect(t.linked.every(v => !v)).toBe(true);
    expect(t.writes).toBe(0);
    await expect(checkStick(session)).resolves.toBeDefined();
  });

  it('reports transport errors and never retries a failed press', async () => {
    const session = await connectDemo(), t = session.transport as MockStick;
    const events: number[] = [];
    t.sendLink = async f => { events.push(f[21]); if (f[21]) throw new Error('Target lost'); };
    await expect(runLink(session, linkDefaults(t.flash), vi.fn(), async (s, signal) => {
      s.set(1);
      return new Promise(resolve => signal.addEventListener('abort', () => resolve(undefined)));
    })).rejects.toThrow('Target lost');
    expect(events).toEqual([0, 1, 0]);
  });
});

it('stops before any output if USB information conflicts with T-Link support', async () => {
  const session = await connectDemo();
  const { capabilities } = await import('./metadata');
  session.capability = capabilities({ version: 0x220c, values: { 7: 'Other' } });
  await expect(runLink(session, linkDefaults(session.original), () => {}, async () => undefined)).rejects.toThrow(/does not advertise/);
  expect((session.transport as MockStick).linkReports).toBe(0);
});
