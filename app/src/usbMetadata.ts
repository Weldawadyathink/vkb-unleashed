import { firmwareWord, formatName } from './core/block';
import { buttonNames, capabilities, infoIndices, utf16String, type DeviceStrings, type StringGroup } from './core/metadata';
import { MockStick } from './core/mock';
import { bounded, isController, VKB_VENDOR_ID, WebHidTransport } from './core/webhid';
import { exclusive, type Session } from './session';

// WebUSB is optional. Only standard, device-recipient USB string descriptor reads are issued.
interface DescriptorDevice {
  vendorId: number;
  productId: number;
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  controlTransferIn(setup: {
    requestType: 'standard'; recipient: 'device'; request: 6; value: number; index: number;
  }, length: number): Promise<{ status: string; data?: DataView }>;
}
interface USB {
  requestDevice(options: { filters: { vendorId: number; productId: number }[] }): Promise<DescriptorDevice>;
  getDevices(): Promise<DescriptorDevice[]>;
}
const webUsb = () => (globalThis.navigator as Navigator & { usb?: USB })?.usb;
export const canReadStrings = (session: Session) =>
  session.source === 'demo' || !!(session.transport && (globalThis.window?.unleashed?.usbStrings || webUsb()));

export async function descriptorStrings(d: DescriptorDevice, mode: StringGroup) {
  const values: Record<number, string> = {};
  const read = async (i: number, language: number) => {
    const result = await bounded(d.controlTransferIn({
      requestType: 'standard', recipient: 'device', request: 6, value: 0x300 | i, index: language,
    }, 255));
    return result.status === 'ok' ? result.data : undefined;
  };
  const languages = await read(0, 0);
  const lang = languages && languages.byteLength >= 4 && languages.getUint8(0) >= 4 &&
    languages.getUint8(1) === 3 ? languages.getUint16(2, true) : 0x409;
  const indices = mode === 'info' ? infoIndices : Array.from({ length: 100 }, (_, i) => i + 100);
  const start = performance.now();
  for (const i of indices) {
    if (performance.now() - start > 12000) throw new Error('The controller took too long to return its USB labels.');
    const value = utf16String(await read(i, lang));
    if (value) values[i] = value;
  }
  if (!Object.keys(values).length) throw new Error('This interface did not return the requested USB strings.');
  return { version: 0, values };
}

async function browserStrings(usb: USB, d: DescriptorDevice, productId: number, mode: StringGroup) {
  if (d.vendorId !== VKB_VENDOR_ID || d.productId !== productId || d.opened)
    throw new Error('Choose the same VKB product in the USB picker.');
  const granted = await bounded(usb.getDevices());
  const matches = granted.filter(dev => dev.vendorId === VKB_VENDOR_ID && dev.productId === productId);
  if (matches.length !== 1 || matches[0] !== d) throw new Error('Multiple USB devices match. Connect only the selected controller.');
  const opening = d.open();
  try { await bounded(opening); }
  catch {
    void opening.then(() => d.close()).catch(() => {});
    throw new Error('The browser cannot open this USB interface. Try the desktop reader in Diagnostics.');
  }
  try { return await descriptorStrings(d, mode); }
  finally { await bounded(d.close()).catch(() => {}); }
}

function demoStrings(device: MockStick, name: string, mode: StringGroup): DeviceStrings {
  if (mode === 'labels' && device.labels?.size) return { version: firmwareWord(device.flash),
    values: Object.fromEntries([...device.labels].slice(0, 100).map(([line, label], n) => [100 + n, 'B#' + line + ' ' + label])) };
  if (mode === 'labels') return { version: firmwareWord(device.flash),
    values: { 100: 'B#10 Primary trigger', 101: 'B#09 Second stage', 102: 'B#41 Base switch' } };
  let slots = 1;
  const values: Record<number, string> = { 7: 'T-Link', 8: 'NJoy32 simulator', 10: '*1', 12: formatName(device.flash.length), 15: 'MD-', 20: '00000180Simulated ' + name };
  for (const n of device.slots.keys()) {
    slots |= 1 << n;
    values[20 + n] = '00000180Alternate ' + n;
  }
  values[19] = '#01' + slots.toString(16).padStart(2, '0');
  return { version: firmwareWord(device.flash), values };
}

export async function readMetadata(s: Session, mode: StringGroup) {
  const t = s.transport;
  if (!t || s.productId === undefined || !s.unit) throw new Error('Connect the controller first.');
  const pid = s.productId;
  const desktop = globalThis.window?.unleashed?.usbStrings;
  const browser = !desktop && !(t instanceof MockStick) ? webUsb() : undefined;
  // A chooser needs transient activation. Request permission before waiting for the USB lock.
  const picked = browser ? await browser.requestDevice({ filters: [{ vendorId: VKB_VENDOR_ID, productId: pid }] }).catch(e => {
    if (e?.name === 'NotFoundError') throw new Error('No USB device selected. Your HID session is still open.');
    throw e;
  }) : undefined;
  return exclusive(s, async () => {
    let data: DeviceStrings;
    if (t instanceof MockStick) data = demoStrings(t, s.name, mode);
    else {
      if (!(t instanceof WebHidTransport) || !t.connected || t.productId !== pid || s.transport !== t)
        throw new Error('The controller has changed. Reconnect and try again.');
      const same = (await bounded(navigator.hid.getDevices())).filter(d => isController(d) && d.productId === pid);
      if (same.length !== 1 || same[0] !== t.device) throw new Error('Connect just one controller of this model to read its labels.');
      if (desktop) data = await desktop(pid, mode);
      else if (browser && picked) data = await browserStrings(browser, picked, pid, mode);
      else throw new Error('This browser cannot read indexed USB strings. Use the desktop app.');
      if (!t.connected || s.transport !== t || data.version && data.version !== firmwareWord(s.original))
        throw new Error('The USB metadata does not match the connected controller.');
    }
    if (mode === 'info') s.capability = capabilities(data);
    else s.labels = buttonNames(data);
  });
}
