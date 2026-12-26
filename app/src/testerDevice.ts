import { reportFormats, Tester, type ReportFormat } from './core/tester';
import { BOOT_PIDS, bounded, openHidDevice, VKB_VENDOR_ID } from './core/webhid';

export interface Active {
  name: string;
  reader: Tester;
  formats: ReportFormat[];
  device?: HIDDevice;
  pad?: number;
  paused: boolean;
  gone: boolean;
  off?: () => void;
}
export interface Game { name: string; index: number; axes: number; buttons: number }
export const gamepads = () => Array.from(navigator.getGamepads?.() ?? []).filter((g): g is Gamepad => !!g?.connected);
export const eligible = (d: HIDDevice) => d.vendorId === VKB_VENDOR_ID && !BOOT_PIDS.includes(d.productId) &&
  d.collections.some(c => c.usagePage === 2 || c.usagePage === 1 && [4, 5, 8].includes(c.usage ?? 0) || (c.usagePage ?? 0) >= 0xff00);
export const gameLabel = (g: Gamepad) => g.id || 'Game controller ' + (g.index + 1);

export function released(s?: Active) {
  if (!s) return;
  const off = s.off;
  s.off = undefined;
  off?.();
  s.reader.capturing = false;
  if (off && s.device?.opened) return bounded(s.device.close()).catch(() => {});
}

export async function openTester(device: HIDDevice) {
  let gone = false;
  const unplug = (e: HIDConnectionEvent) => { if (e.device === device) gone = true; };
  navigator.hid.addEventListener('disconnect', unplug);
  try {
    await openHidDevice(device);
    try {
      if (gone || !device.opened) throw new Error('Controller disconnected while opening.');
      return usbTest(device);
    } catch (e) {
      if (device.opened) await bounded(device.close()).catch(() => {});
      throw e;
    }
  } finally { navigator.hid.removeEventListener('disconnect', unplug); }
}

function usbTest(device: HIDDevice) {
  const formats = reportFormats(device.collections);
  const s: Active = { name: device.productName || 'VKB device', device, formats,
    reader: new Tester('USB', formats), paused: false, gone: false };
  const input = (e: HIDInputReportEvent) => {
    if (s.gone || s.paused) return;
    s.reader.usb(e.reportId, new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength), performance.now());
  };
  device.addEventListener('inputreport', input);
  s.off = () => device.removeEventListener('inputreport', input);
  return s;
}

export function padTest(g: Gamepad): Active {
  return { name: gameLabel(g), pad: g.index, formats: [], reader: new Tester('Gamepad', [], g), paused: false, gone: false };
}

export async function pickTestInterface() {
  const chosen = await navigator.hid.requestDevice({ filters: [{ vendorId: VKB_VENDOR_ID }] });
  if (!chosen.length) return undefined;
  const valid = chosen.filter(eligible);
  const device = valid.find(d => d.collections.some(c => c.usagePage === 1 && (c.usage === 4 || c.usage === 5))) ?? valid[0];
  if (!device) throw new Error('Choose a VKB joystick or vendor interface.');
  return device;
}

export function getPad(list: readonly (Gamepad | null)[], index: number, name: string) {
  const pad = list[index];
  if (!pad?.connected || gameLabel(pad) !== name) throw new Error('The controller changed. Select it again.');
  return pad;
}
