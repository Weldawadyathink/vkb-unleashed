import { checkAddress, SHIFT_MASK } from './busFrames';
import { globalShift, globalSub, virtualBus } from './device';
import { u16 } from './input';
import { moduleBase, moduleSettings, moduleSlot, moduleSummary } from './modules';
import { systemAddress } from './ports';
import { isProfileSize } from './block';

export const sourceAddress = (b: Uint8Array) => u16(b, 0x32c);
export const sourceMask = (b: Uint8Array) => (globalShift.read(b) ? 3 : 0) | (globalSub.read(b) ? SHIFT_MASK & ~3 : 0);
export const showAddress = (pid: number) => (pid >> 8) + '.' + (pid & 255);
export const pidText = (pid: number) => pid.toString(16).toUpperCase().padStart(4, '0');

export function parsePid(value: string) {
  const clean = value.trim().replace(/^0x/i, '');
  return /^[a-f\d]{4}$/i.test(clean) ? parseInt(clean, 16) : 0;
}

export function setupSource(b: Uint8Array, pid: number, shift: boolean, sub: boolean) {
  checkAddress(pid);
  if (!isProfileSize(b.length)) throw new Error('Unrecognized source profile size.');
  virtualBus.write(b, 1);
  systemAddress[0].write(b, pid >> 8);
  systemAddress[1].write(b, pid & 255);
  globalShift.write(b, +shift);
  globalSub.write(b, +sub);
}

export interface Receiver {
  index: number;
  pid: number;
  first: number;
  registers: number;
  axes: number;
  /** Select the example trim controls in the NJoy32 manual, section 12.6. */
  trim: boolean;
}

export const modules = (b: Uint8Array) => Array.from({ length: 8 }, (_, i) => moduleSummary(b, i));
export const receivers = (b: Uint8Array) => modules(b).filter(d => d.type === 1 && d.port === 4);

export function setupReceiver(b: Uint8Array, plan: Receiver) {
  const { index, pid, first, registers, axes, trim } = plan;
  checkAddress(pid);
  const at = moduleBase(index);
  if (!isProfileSize(b.length)) throw new Error('Unrecognized target profile size.');
  const slots = modules(b);
  if (slots[index].type) throw new Error('Select an empty module slot.');
  if (slots.some(d => d.type && d.port === 4 && d.address === showAddress(pid)))
    throw new Error('A virtual module already uses ' + showAddress(pid) + '.');
  if (![first, registers, axes].every(Number.isInteger) || first < 1 || first > 16 ||
    registers < 0 || first + registers > 17 || axes < 0 || axes > 8)
    throw new Error('Keep registers within 1–16 and axes within 0–8.');
  if (!registers && !axes) throw new Error('Receive at least one button register or axis.');
  if (trim && axes !== 8) throw new Error('The trim example uses all eight source axes.');
  const conflict = slots.find(d => d.type && d.count && registers && d.first < first + registers && d.first + d.count > first);
  if (conflict) throw new Error('Button registers overlap module ' + (conflict.index + 1) + ' · ' + conflict.name + '.');

  const { connection, resources } = moduleSettings(index);
  // Initialize only this confirmed unused record. Do not enable any USB outputs or change physical lines.
  b.fill(0, at, at + 16);
  connection[0].write(b, 1); // Generic device
  connection[1].write(b, 3); // Virtual
  connection[2].write(b, 3); // 8 ms
  connection[3].write(b, pid >> 8);
  connection[4].write(b, pid & 255);
  resources[0].write(b, first);
  resources[1].write(b, registers);
  resources[3].write(b, axes);
  if (trim) {
    for (const [from, to] of [[4, 7], [7, 1], [8, 2]]) {
      const [role, axis] = moduleSlot(index, from - 1);
      role.write(b, 3);
      axis.write(b, to);
    }
  }
}

export function sourceIssue(source: Uint8Array, pid: number) {
  try { checkAddress(pid); } catch (e) { return (e as Error).message; }
  if (!virtualBus.read(source)) return 'Enable Virtual bus over USB on the source controller first.';
  if (sourceAddress(source) !== pid) return 'The source controller address must be ' + showAddress(pid) + '.';
  return '';
}

export function receiverIssue(target: Uint8Array, pid: number) {
  const found = receivers(target).filter(d => d.address === showAddress(pid));
  if (!found.length) return 'Add a Generic device on the Virtual port at ' + showAddress(pid) + ' to the target.';
  if (found.length > 1 || found[0].alt) return 'Use one primary virtual module for this address.';
  const { axes, count, end } = found[0];
  if (axes > 8 || end > 128 || (!axes && !count)) return 'Check the axes and button registers for this virtual module.';
  return '';
}
