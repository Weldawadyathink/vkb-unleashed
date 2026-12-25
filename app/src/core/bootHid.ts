import { Bootloader, type LoaderIO } from './bootloader';
import { reportSummary } from './commands';
import { RECORD_SIZE } from './firmware';
import { REPORT_ID } from './protocol';
import { bounded, openHidDevice, VKB_VENDOR_ID, webHidAvailable } from './webhid';

const LOADER_IDS = [0x0915, 0x0916];
const BOOT_MS = 6000;
export function isLoader(device: HIDDevice) {
  return device.vendorId === VKB_VENDOR_ID && LOADER_IDS.includes(device.productId) &&
    reportSummary(device.collections).some(r => r.kind === 'feature' && r.id === REPORT_ID && r.bytes === RECORD_SIZE);
}

class LoaderTransport implements LoaderIO {
  private readonly device: HIDDevice;
  private disconnected = false;
  private readonly lost = (e: HIDConnectionEvent) => { if (e.device === this.device) this.disconnected = true; };
  constructor(device: HIDDevice) {
    this.device = device;
    navigator.hid.addEventListener('disconnect', this.lost);
  }
  private check() {
    if (this.disconnected || !this.device.opened) throw new Error('Bootloader disconnected.');
  }
  async send(data: Uint8Array) {
    this.check();
    if (data.length !== RECORD_SIZE) throw new Error('Unexpected programming record size.');
    await bounded(this.device.sendFeatureReport(REPORT_ID, data as BufferSource), BOOT_MS);
  }
  async receive() {
    this.check();
    const v = await bounded(this.device.receiveFeatureReport(REPORT_ID), BOOT_MS);
    const data = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    if (data.length === RECORD_SIZE + 1 && data[0] === REPORT_ID) return data.subarray(1);
    if (data.length !== RECORD_SIZE) throw new Error('Unexpected bootloader report size.');
    return data;
  }
  async close() {
    navigator.hid.removeEventListener('disconnect', this.lost);
    if (!this.disconnected && this.device.opened) await bounded(this.device.close()).catch(() => {});
    this.disconnected = true;
  }
}

export async function requestBootloader() {
  if (!webHidAvailable()) throw new Error('WebHID is unavailable. Use the desktop app or a secure Chromium page.');
  const filters = LOADER_IDS.map(productId => ({ vendorId: VKB_VENDOR_ID, productId }));
  const picked = await navigator.hid.requestDevice({ filters });
  if (!picked.length) return;
  const devices = picked.filter(isLoader);
  if (devices.length !== 1) throw new Error('Select a single VKB 0915 or 0916 bootloader with a 272-byte feature report.');
  const device = devices[0];
  if (device.opened) throw new Error('This bootloader is already in use.');
  await openHidDevice(device);
  return { loader: new Bootloader(new LoaderTransport(device)), product: device.productId, name: device.productName.trim() || 'VKB bootloader' };
}
