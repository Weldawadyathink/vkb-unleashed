import { checkLinkFrame, LINK_ID, LINK_BYTES } from './link';
import { checkBusFrame } from './busFrames';
// WebHID transport (Chrome, Edge). The only place that touches the browser's device API.
import { FRAME, REPORT_ID, Transport } from './protocol';

export const VKB_VENDOR_ID = 0x231d;
export const webHidAvailable = () => typeof navigator !== 'undefined' && !!navigator.hid;
export const BOOT_PIDS = [0x0912, 0x0913, 0x0915, 0x0916];

export function hasReport(collections: HIDCollectionInfo[], reportId: number): boolean {
  return collections.some(c => c.featureReports?.some(r => r.reportId === reportId) || hasReport(c.children ?? [], reportId));
}

function hasLink(collections: HIDCollectionInfo[]): boolean {
  return collections.some(c => c.outputReports?.some(report => report.reportId === LINK_ID && (!report.items?.length ||
    report.items.reduce((n, item) => n + (item.reportCount ?? 0) * (item.reportSize ?? 0), 0) === LINK_BYTES * 8)) || hasLink(c.children ?? []));
}

/** A single VKB device can expose several interfaces, including keyboards. */
export function isController(device: HIDDevice): boolean {
  return device.vendorId === VKB_VENDOR_ID && !BOOT_PIDS.includes(device.productId) &&
    device.productId !== 0 && hasReport(device.collections, REPORT_ID);
}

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

/**
 * Chrome leaves a call on a stick that has gone away pending for ever: it neither resolves nor rejects, and the
 * device object goes on saying it is open. (Seen with a stick that restarted behind the page.) So nothing here waits
 * without a limit; an exchange with a live stick takes a few milliseconds.
 */
export function bounded<T>(work: Promise<T>, timeout = ANSWER_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The device stopped answering. It may have been unplugged or restarted.')), timeout);
    work.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

export class WebHidTransport implements Transport {
  readonly pace = 5;
  readonly linkCapable: boolean;
  private gone = false;
  private readonly onGone = (e: HIDConnectionEvent) => { if (e.device === this.device) this.gone = true; };

  constructor(readonly device: HIDDevice) {
    this.linkCapable = hasLink(device.collections ?? []);
    navigator.hid.addEventListener('disconnect', this.onGone);
  }

  get name() { return this.device.productName.trim(); }
  get productId() { return this.device.productId; }
  get connected() { return this.device.opened && !this.gone; }

  private live() {
    if (this.gone) throw new Error('The stick was disconnected.');
  }

  async sendLink(frame: Uint8Array) {
    this.live();
    if (!this.linkCapable) throw new Error('The VKB link output report is unavailable.');
    checkLinkFrame(frame);
    await bounded(this.device.sendReport(LINK_ID, frame as BufferSource));
  }

  async sendBus(frame: Uint8Array) {
    this.live();
    if (!this.linkCapable) throw new Error('The VKB link output report is unavailable.');
    checkBusFrame(frame);
    await bounded(this.device.sendReport(LINK_ID, frame as BufferSource));
  }

  async send(data: Uint8Array): Promise<void> {
    this.live();
    await bounded(this.device.sendFeatureReport(REPORT_ID, data as BufferSource));
  }

  async receive(): Promise<Uint8Array> {
    this.live();
    const view = await bounded(this.device.receiveFeatureReport(REPORT_ID));
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    // Chrome includes the report id as the first byte; the spec says it should not.
    if (bytes.length === FRAME + 1 && bytes[0] === REPORT_ID) return bytes.subarray(1);
    if (bytes.length !== FRAME) throw new Error('Unexpected HID report size or report ID.');
    return bytes;
  }

  onInput(listener: (reportId: number, data: Uint8Array) => void): () => void {
    const handler = (e: HIDInputReportEvent) =>
      listener(e.reportId, new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength));
    this.device.addEventListener('inputreport', handler);
    return () => this.device.removeEventListener('inputreport', handler);
  }

  async close(): Promise<void> {
    navigator.hid.removeEventListener('disconnect', this.onGone);
    const close = this.device.opened && !this.gone;
    this.gone = true;
    if (close) await bounded(this.device.close()).catch(() => {});
  }
}

const opening = new WeakSet<HIDDevice>();

/** An open handle belongs to its original tool. Quarantine a timed-out request
 * until the browser settles it, so late cleanup cannot close a newer session. */
export async function openHidDevice(device: HIDDevice, timeout = ANSWER_MS): Promise<void> {
  if (device.opened || opening.has(device))
    throw new Error('This interface is already open. Close its other session first.');
  opening.add(device);
  const request = Promise.resolve().then(() => device.open());
  try {
    await bounded(request, timeout);
    opening.delete(device);
  } catch (error) {
    void request.then(() => device.close()).catch(() => {}).finally(() => opening.delete(device));
    throw error;
  }
}

async function open(device: HIDDevice): Promise<WebHidTransport> {
  if (!isController(device)) throw new Error('This interface does not provide the VKB configuration report (0x59).');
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
  return devices.find(isController) ?? devices[0];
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
