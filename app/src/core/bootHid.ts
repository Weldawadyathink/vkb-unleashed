import { Bootloader, type LoaderIO } from './bootloader';
import { isLoader, LOADER_IDS, RECORD_SIZE, VKB_VENDOR_ID } from './hidLayout';
import { REPORT_ID } from './protocol';
import { HidHandle, openHidDevice, webHidAvailable } from './webhid';
export { isLoader } from './hidLayout';

const BOOT_MS = 6000;

class LoaderTransport extends HidHandle implements LoaderIO {
  constructor(device: HIDDevice) { super(device, 'Bootloader'); }
  async send(data: Uint8Array) {
    if (data.length !== RECORD_SIZE) throw new Error('Unexpected programming record size.');
    await this.transfer(() => this.device.sendFeatureReport(REPORT_ID, data as BufferSource), BOOT_MS);
  }
  async receive() {
    const v = await this.transfer(() => this.device.receiveFeatureReport(REPORT_ID), BOOT_MS);
    const data = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    if (data.length === RECORD_SIZE + 1 && data[0] === REPORT_ID) return data.subarray(1);
    if (data.length !== RECORD_SIZE) throw new Error('Unexpected bootloader report size.');
    return data;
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
