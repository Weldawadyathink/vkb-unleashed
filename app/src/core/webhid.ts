import { checkLinkFrame, LINK_ID, LINK_BYTES } from './link';
import { checkBusFrame } from './busFrames';
import { FRAME, REPORT_ID, Transport } from './protocol';
import { hasSizedReport, isController, VKB_VENDOR_ID } from './hidLayout';
export { BOOT_PIDS, hasSizedReport, isController, VKB_VENDOR_ID } from './hidLayout';

export const webHidAvailable = () => typeof navigator !== 'undefined' && !!navigator.hid;

/** Whether this browser can reach a stick: `not-chromium` (Firefox, Safari, anything on an iPhone), or Chromium without WebHID. */
export type BrowserFit = 'ok' | 'not-chromium' | 'no-webhid';

interface Nav { userAgent: string; userAgentData?: { brands?: { brand: string }[] } }

/**
 * Only browsers built on Chromium (Chrome, Edge, Opera, Vivaldi, Brave) have WebHID. Chromium names itself in
 * `navigator.userAgentData`, which no other engine has; failing that, the user-agent string, where Firefox and Safari
 * never write "Chrome/" (nor does Chrome on iOS, which is Safari underneath).
 */
export function browserFit(nav: Nav = navigator as Nav, hid = webHidAvailable()): BrowserFit {
  const brands = nav.userAgentData?.brands;
  const chromium = brands?.length ? brands.some((b) => b.brand === 'Chromium') : /\b(Chrome|Chromium)\/\d/.test(nav.userAgent);
  return !chromium ? 'not-chromium' : hid ? 'ok' : 'no-webhid';
}

const ANSWER_MS = 1500;
class HidTimeout extends Error {}

/**
 * Chrome leaves a call on a stick that has gone away pending for ever: it neither resolves nor rejects, and the
 * device object goes on saying it is open. (Seen with a stick that restarted behind the page.) So nothing here waits
 * without a limit; an exchange with a live stick takes a few milliseconds.
 */
export function bounded<T>(work: Promise<T>, timeout = ANSWER_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new HidTimeout('The device stopped answering. It may have been unplugged or restarted.')), timeout);
    work.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

// A timeout stops waiting, but the OS can still be finishing the transfer.
// Keep ownership until it settles or a real disconnect ends that USB session.
const pending = new WeakMap<HIDDevice, Set<Promise<unknown>>>();

function hold(device: HIDDevice, request: Promise<unknown>) {
  const requests = pending.get(device) ?? new Set<Promise<unknown>>();
  const release = () => {
    navigator.hid.removeEventListener('disconnect', disconnected);
    if (pending.get(device) === requests && !requests.size) pending.delete(device);
  };
  const disconnected = (e: HIDConnectionEvent) => {
    if (device !== e.device) return;
    requests.clear();
    release();
  };
  const finished = () => { requests.delete(request); release(); };
  requests.add(request);
  pending.set(device, requests);
  navigator.hid.addEventListener('disconnect', disconnected);
  void request.then(finished, finished);
}

export async function closeHidDevice(device: HIDDevice) {
  if (!device.opened) return;
  try {
    const request = device.close();
    hold(device, request);
    await bounded(request);
  } catch { /* The browser may already have removed this interface. */ }
}

/** Shared lifetime for configuration, link and bootloader transfers. */
export class HidHandle {
  protected readonly lifetime = new AbortController();
  private closing?: Promise<void>;
  private request?: Promise<unknown>;

  constructor(readonly device: HIDDevice, private readonly label: string) {
    navigator.hid.addEventListener('disconnect', e => {
      if (device === e.device) this.lifetime.abort();
    }, { signal: this.lifetime.signal });
  }

  get ended() { return this.lifetime.signal; }
  get connected() { return this.device.opened && !this.ended.aborted; }

  protected async transfer<T>(start: () => Promise<T>, timeout = ANSWER_MS) {
    if (!this.connected) throw new Error(this.label + ' disconnected.');
    if (this.request) throw new Error('Another USB transfer is still in progress.');
    const request = this.request = start();
    try {
      const result = await bounded(request, timeout);
      // A completed send may intentionally switch to another USB mode.
      // Never return data from a read that outlived its original session.
      if (result !== undefined && !this.connected) throw new Error(this.label + ' disconnected.');
      return result;
    } catch (e) {
      if (e instanceof HidTimeout) void this.close();
      throw e;
    } finally { this.request = undefined; }
  }

  close() {
    if (!this.ended.aborted) {
      if (this.request) hold(this.device, this.request);
      this.lifetime.abort();
      this.closing = closeHidDevice(this.device);
    }
    return this.closing ?? Promise.resolve();
  }
}

export class WebHidTransport extends HidHandle implements Transport {
  readonly pace = 5;
  readonly linkCapable: boolean;
  get inputLayout() {
    const { vendorId, productId, collections } = this.device;
    return { vendorId, productId, collections };
  }

  constructor(device: HIDDevice) {
    super(device, 'Controller');
    this.linkCapable = hasSizedReport(device.collections ?? [], 'outputReports', LINK_ID, LINK_BYTES);
  }

  get name() { return this.device.productName.trim(); }
  get productId() { return this.device.productId; }

  async sendLink(frame: Uint8Array) {
    if (!this.linkCapable) throw new Error('The VKB link output report is unavailable.');
    checkLinkFrame(frame);
    await this.transfer(() => this.device.sendReport(LINK_ID, frame as BufferSource));
  }

  async sendBus(frame: Uint8Array) {
    if (!this.linkCapable) throw new Error('The VKB link output report is unavailable.');
    checkBusFrame(frame);
    await this.transfer(() => this.device.sendReport(LINK_ID, frame as BufferSource));
  }

  async send(data: Uint8Array): Promise<void> {
    if (data.length !== FRAME) throw new Error('Unexpected VKB configuration frame size.');
    await this.transfer(() => this.device.sendFeatureReport(REPORT_ID, data as BufferSource));
  }

  async receive(): Promise<Uint8Array> {
    const view = await this.transfer(() => this.device.receiveFeatureReport(REPORT_ID));
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    // Chrome includes the report id as the first byte; the spec says it should not.
    if (bytes.length === FRAME + 1 && bytes[0] === REPORT_ID) return bytes.subarray(1);
    if (bytes.length !== FRAME) throw new Error('Unexpected HID report size or report ID.');
    return bytes;
  }

  onInput(listener: (reportId: number, data: Uint8Array) => void): () => void {
    const handler = (e: HIDInputReportEvent) =>
      listener(e.reportId, new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength));
    this.device.addEventListener('inputreport', handler, { signal: this.lifetime.signal });
    return () => this.device.removeEventListener('inputreport', handler);
  }
}

const opening = new WeakSet<HIDDevice>();

/** An open handle belongs to its original tool. Quarantine a timed-out request
 * until the browser settles it, so late cleanup cannot close a newer session. */
export async function openHidDevice(device: HIDDevice, timeout = ANSWER_MS): Promise<void> {
  if (pending.has(device))
    throw new Error('An earlier USB operation is still pending. Wait for it to finish. If a firmware update was interrupted, check the recovery guide.');
  if (device.opened || opening.has(device))
    throw new Error('This interface is already open. Close its other session first.');
  let disconnected = false;
  const gone = (e: HIDConnectionEvent) => { if (e.device === device) disconnected = true; };
  navigator.hid.addEventListener('disconnect', gone);
  opening.add(device);
  const request = Promise.resolve().then(() => device.open());
  try {
    await bounded(request, timeout);
    if (disconnected || !device.opened) throw new Error('Controller disconnected while opening.');
    opening.delete(device);
  } catch (error) {
    void request.then(() => device.close()).catch(() => {}).finally(() => opening.delete(device));
    throw error;
  } finally { navigator.hid.removeEventListener('disconnect', gone); }
}

const missingReport = 'Choose a VKB controller with a 128-byte configuration report (0x59). For a bootloader, open Firmware recovery.';

async function open(device: HIDDevice): Promise<WebHidTransport> {
  if (!isController(device)) throw new Error(missingReport);
  await openHidDevice(device);
  return new WebHidTransport(device);
}

/** Sticks this page has already been allowed to use. */
export async function grantedSticks(): Promise<HIDDevice[]> {
  if (!webHidAvailable()) return [];
  return (await bounded(navigator.hid.getDevices())).filter(isController);
}

/** Ask the user to pick a stick. Must be called from a click. Null if they dismissed the chooser. */
export async function pickController() {
  if (!webHidAvailable()) throw new Error('WebHID is unavailable. Use the desktop app or a secure desktop Chromium page.');
  const devices = await navigator.hid.requestDevice({ filters: [{ vendorId: VKB_VENDOR_ID }] });
  if (!devices.length) return null;
  const matches = devices.filter(isController);
  if (!matches.length) throw new Error(missingReport);
  if (matches.length > 1) throw new Error('Several VKB configuration interfaces match. Select one controller at a time.');
  return matches[0];
}

export async function requestStick(current?: Transport): Promise<WebHidTransport | null> {
  const picked = await pickController();
  if (!picked) return null;
  // A new wrapper around a still-open device would close the very same HID handle
  // when checkStick retires its old transport.
  if (current instanceof WebHidTransport && current.device === picked && current.connected) return current;
  return open(picked);
}

export const openGranted = open;
