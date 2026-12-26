import { firmwareWord, formatName } from './core/block';
import { buttonNames, capabilities, type Capability, infoIndices, utf16String, type DeviceStrings, type StringGroup } from './core/metadata';
import { MockStick } from './core/mock';
import { bounded, isController, VKB_VENDOR_ID, WebHidTransport } from './core/webhid';
import { exclusive, usbLock, type Session } from './session';

// WebUSB is optional. Only standard, device-recipient USB string descriptor reads are issued.
interface DescriptorDevice {
  vendorId: number;
  productId: number;
  deviceVersionMajor?: number;
  deviceVersionMinor?: number;
  deviceVersionSubminor?: number;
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

// Chromium splits bcdDevice into the high byte and two nibbles. Keep
// hexadecimal revisions such as 2.20.C intact instead of decimal parsing.
export function usbFirmware({ deviceVersionMajor: major, deviceVersionMinor: minor, deviceVersionSubminor: sub }: Pick<DescriptorDevice,
  'deviceVersionMajor' | 'deviceVersionMinor' | 'deviceVersionSubminor'>) {
  if (major == null || minor == null || sub == null || ![major, minor, sub].every(Number.isInteger) ||
    major < 0 || major > 255 || minor < 0 || minor > 15 || sub < 0 || sub > 15) return 0;
  return major << 8 | minor << 4 | sub;
}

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
  return { version: usbFirmware(d), values };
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

// Ask for the USB grant during the click, before waiting on a lock. The
// returned operation validates the HID handle again inside the lock.
async function prepareStrings(t: WebHidTransport, mode: StringGroup) {
  const pid = t.productId;
  const desktop = globalThis.window?.unleashed?.usbStrings;
  const browser = !desktop ? webUsb() : undefined;
  const picked = browser ? await browser.requestDevice({ filters: [{ vendorId: VKB_VENDOR_ID, productId: pid }] }).catch(e => {
    if (e?.name === 'NotFoundError') throw new Error('No USB device selected.');
    throw e;
  }) : undefined;
  return async () => {
    if (!t.connected || t.productId !== pid) throw new Error('The controller has changed. Reconnect and try again.');
    const same = (await bounded(navigator.hid.getDevices())).filter(d => isController(d) && d.productId === pid);
    if (same.length !== 1 || same[0] !== t.device) throw new Error('Connect just one controller of this model to read its labels.');
    let data: DeviceStrings;
    if (desktop) data = await desktop(pid, mode);
    else if (browser && picked) data = await browserStrings(browser, picked, pid, mode);
    else throw new Error('This browser cannot read indexed USB strings. Use the desktop app.');
    if (!t.connected) throw new Error('The USB metadata does not match the connected controller.');
    return data;
  };
}

/** Start the USB chooser from the user's click, then keep the generation
 * check and any dependent feature reports under one exclusive lock. */
export async function withGeneration<T>(t: WebHidTransport, work: (info: Capability) => Promise<T>) {
  const read = await prepareStrings(t, 'info');
  return usbLock(async () => work(capabilities(await read())));
}

export async function readGeneration(t: WebHidTransport) {
  return withGeneration(t, async info => info);
}

/** Firmware restart checks already own the transaction lock. The separate
 * permission prompt must still start from the user's click. */
export async function readRestartGeneration(t: WebHidTransport) {
  const read = await prepareStrings(t, 'info');
  return capabilities(await read());
}

export async function readMetadata(s: Session, mode: StringGroup) {
  const t = s.transport;
  if (!t || s.productId === undefined || !s.unit) throw new Error('Connect the controller first.');
  if (!(t instanceof MockStick) && (!(t instanceof WebHidTransport) || t.productId !== s.productId))
    throw new Error('The controller has changed. Reconnect and try again.');
  const read = t instanceof MockStick ? () => demoStrings(t, s.name, mode) : await prepareStrings(t, mode);
  return exclusive(s, async () => {
    if (s.transport !== t) throw new Error('The controller has changed. Reconnect and try again.');
    const data = await read();
    if (s.transport !== t) throw new Error('The controller has changed. Reconnect and try again.');
    if (data.version && data.version !== firmwareWord(s.original)) {
      // The previous inventory must not authorize a transfer after conflicting evidence.
      s.usbVersionMismatch = true;
      s.capability = undefined;
      s.labels = undefined;
      s.checked = { how: 'check', ok: false, at: new Date() };
      throw new Error('The USB metadata does not match the connected controller. Read device info again or reconnect.');
    }
    if (mode === 'info') {
      if (data.version) s.usbVersionMismatch = false;
      s.capability = capabilities(data);
    } else s.labels = buttonNames(data);
  });
}
