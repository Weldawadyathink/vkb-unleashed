import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestBootloader } from './bootHid';
import { linkDefaults, linkFrame } from './link';
import { demoBlock } from './mock';
import { FRAME } from './protocol';
import { openHidDevice, openGranted, WebHidTransport } from './webhid';

function fake(boot = false) {
  const bus = Object.assign(new EventTarget(), { requestDevice: async () => [d] });
  vi.stubGlobal('navigator', { hid: bus });
  const d = Object.assign(new EventTarget(), {
    opened: true, vendorId: 0x231d, productName: 'VKB', productId: boot ? 0x0916 : 0x0200,
    collections: [{
      featureReports: [{ reportId: 89, items: [{ reportCount: boot ? 272 : 128, reportSize: 8 }] }],
      outputReports: [{ reportId: 88, items: [{ reportCount: 63, reportSize: 8 }] }],
    }],
    open: vi.fn(async () => { d.opened = true; }),
    close: vi.fn(async () => { d.opened = false; }),
    receiveFeatureReport: vi.fn(async () => new DataView(new ArrayBuffer(FRAME))),
    sendFeatureReport: vi.fn(async () => {}),
    sendReport: vi.fn(async () => {}),
  });
  return { d, device: d as unknown as HIDDevice,
    disconnect: () => { d.opened = false; bus.dispatchEvent(Object.assign(new Event('disconnect'), { device: d })); } };
}

describe('USB session lifetime', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  it.each(['receive', 'send', 'link'])('retires a timed-out %s until the pending transfer finishes', async action => {
    const { device, d } = fake();
    const t = new WebHidTransport(device);
    let finish!: () => void;
    const work = new Promise<void>(resolve => { finish = resolve; });
    if (action === 'receive') d.receiveFeatureReport.mockReturnValueOnce(work.then(() => new DataView(new ArrayBuffer(FRAME))));
    if (action === 'send') d.sendFeatureReport.mockReturnValueOnce(work);
    if (action === 'link') d.sendReport.mockReturnValueOnce(work);
    const packet = new Uint8Array(FRAME);
    const pending = expect(action === 'send' ? t.send(packet) : action === 'link' ?
      t.sendLink(linkFrame(linkDefaults(demoBlock()), 0)) : t.receive()).rejects.toThrow('stopped answering');
    await vi.advanceTimersByTimeAsync(1600);
    await pending;
    expect(t.connected).toBe(false);
    expect(d.close).toHaveBeenCalledTimes(1);
    await expect(t.send(packet)).rejects.toThrow(/disconnected/);
    await expect(openGranted(device)).rejects.toThrow(/pending/);
    expect(d.open).not.toHaveBeenCalled();
    finish();
    await vi.advanceTimersByTimeAsync(1);
    const current = await openGranted(device);
    await t.close();
    expect(current.connected).toBe(true);
    await current.send(packet);
    expect(d.sendFeatureReport).toHaveBeenCalledTimes(action === 'send' ? 2 : 1);
    await current.close();
  });

  it('allows a replug after a stuck read without letting late cleanup retire the new handle', async () => {
    const { device, d, disconnect } = fake();
    const stale = new WebHidTransport(device);
    const input = vi.fn();
    stale.onInput(input);
    let finish!: (data: DataView<ArrayBuffer>) => void;
    d.receiveFeatureReport.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const result = expect(stale.receive()).rejects.toThrow('stopped answering');
    await vi.advanceTimersByTimeAsync(1600);
    await result;
    disconnect();
    const fresh = await openGranted(device);
    finish(new DataView(new ArrayBuffer(FRAME)));
    await vi.advanceTimersByTimeAsync(1);
    d.dispatchEvent(Object.assign(new Event('inputreport'), { reportId: 1, data: new DataView(new ArrayBuffer(1)) }));
    expect(input).not.toHaveBeenCalled();
    expect(fresh.connected).toBe(true);
    expect(d.close).toHaveBeenCalledTimes(1);
    await fresh.close();
  });

  it('keeps a pending read isolated when the user closes a workspace first', async () => {
    const { device, d } = fake();
    let finish!: (value: DataView<ArrayBuffer>) => void;
    d.receiveFeatureReport.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const t = new WebHidTransport(device);
    const read = expect(t.receive()).rejects.toThrow(/disconnected/);
    await expect(t.send(new Uint8Array(FRAME))).rejects.toThrow(/in progress/);
    expect(d.sendFeatureReport).not.toHaveBeenCalled();
    await t.close();
    await expect(openGranted(device)).rejects.toThrow(/pending/);
    finish(new DataView(new ArrayBuffer(FRAME)));
    await read;
    const fresh = await openGranted(device);
    expect(fresh.connected).toBe(true);
    await fresh.close();
  });

  it('accepts a completed restart send even when the controller immediately leaves USB', async () => {
    const { device, d, disconnect } = fake();
    d.sendFeatureReport.mockImplementationOnce(async () => { disconnect(); });
    const t = new WebHidTransport(device);
    await t.send(new Uint8Array(FRAME));
    expect(t.connected).toBe(false);
    await expect(t.receive()).rejects.toThrow(/disconnected/);
    expect(d.receiveFeatureReport).not.toHaveBeenCalled();
  });

  it('blocks another tool while a slow close still owns the interface', async () => {
    const { device, d } = fake();
    let finish!: () => void;
    d.close.mockImplementationOnce(() => {
      d.opened = false;
      return new Promise<void>(resolve => { finish = resolve; });
    });
    const t = new WebHidTransport(device);
    const closing = t.close();
    await vi.advanceTimersByTimeAsync(1600);
    await closing;
    await expect(openHidDevice(device)).rejects.toThrow(/pending/);
    finish();
    await vi.advanceTimersByTimeAsync(1);
    await openHidDevice(device);
    expect(d.open).toHaveBeenCalledTimes(1);
  });

  it('does not accept a handle when a disconnect occurs during an open', async () => {
    const { device, d, disconnect } = fake();
    d.opened = false;
    d.open.mockImplementationOnce(async () => { disconnect(); d.opened = true; });
    await expect(openGranted(device)).rejects.toThrow(/disconnected/);
    await vi.advanceTimersByTimeAsync(1);
    expect(d.opened).toBe(false);
    expect(d.sendFeatureReport).not.toHaveBeenCalled();
  });

  it('retires the bootloader after a timed out transfer and blocks another identification request', async () => {
    const { d } = fake(true);
    d.opened = false;
    d.sendFeatureReport.mockReturnValueOnce(new Promise(() => {}));
    const picked = (await requestBootloader())!;
    const pending = expect(picked.loader.inspect()).rejects.toThrow(/stopped answering/);
    await vi.advanceTimersByTimeAsync(6001);
    await pending;
    await expect(picked.loader.inspect()).rejects.toThrow(/disconnected/);
    await expect(requestBootloader()).rejects.toThrow(/pending/);
    expect(d.sendFeatureReport).toHaveBeenCalledTimes(1);
    expect(d.close).toHaveBeenCalledTimes(1);
    await picked.loader.close();
  });
});
