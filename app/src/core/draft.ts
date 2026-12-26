import { axisCount, CLASSIC_SIZE, firmwareWord, hasButtonExtension, withFixedCrc, writeRefusal } from './block';
import { copyLogicExtension, LOGIC_COUNT } from './logic';
import { ledCount, LED_EVENTS_AT, LED_EVENT_SIZE, physicalAxisBase, REGIONS } from './schema';

export interface Snapshot {
  block: Uint8Array;
  imported?: string;
  experimental?: boolean;
}

export interface Timeline<T> {
  past: T[];
  present: T;
  future: T[];
}

export type History = Timeline<Snapshot>;

export const draft = (block: Uint8Array): History => ({ past: [], present: { block: block.slice() }, future: [] });
export const undo = <T>({ past, present, future }: Timeline<T>): Timeline<T> => past.length
  ? { past: past.slice(0, -1), present: past.at(-1)!, future: [present, ...future] }
  : { past, present, future };
export const redo = <T>({ past, present, future }: Timeline<T>): Timeline<T> => future.length
  ? { past: [...past, present], present: future[0], future: future.slice(1) }
  : { past, present, future };

export function push(history: History, next: Snapshot, coalesce = false): History {
  if (history.present.block.every((v, i) => next.block[i] === v)) return history;
  return appendEdit(history, next, coalesce);
}

export function appendEdit<T>({ past, present }: Timeline<T>, next: T, coalesce = false): Timeline<T> {
  return { past: coalesce && past.length ? past : [...past.slice(-99), present], present: next, future: [] };
}

export const PROFILE_PARTS = {
  buttons: 'Button assignments and logic',
  axes: 'Axes and response curves',
  options: 'Global settings, hats and mouse',
  leds: 'Lighting',
  ext: 'Modules and grips',
  detents: 'Detents',
} as const;

export type Part = keyof typeof PROFILE_PARTS;
export type ImportMode = 'full' | 'preserve' | Part[];

/** Preserve the measured gains, bias, sensor geometry, scale, calibration flags and per-axis auto options. */
function keepCalibration(from: Uint8Array, to: Uint8Array) {
  const copy = (offset: number, mask: number) => { to[offset] = (from[offset] & mask) | (to[offset] & ~mask); };
  copy(0xb, 3);
  copy(0xc, 0xff);
  copy(0xf, 0xe0); // Preserve the USB product ID mode and bias.
  // The old folding trigger has its own gain, bias and base. Firmware 2.14+
  // hides the fields. The high bit of 0x321 still enables the trigger.
  to.set(from.subarray(0x31e, 0x321), 0x31e);
  copy(0x321, 0x7f);
  // System address and user-defined serial stay with the receiving controller.
  // Explicit full restore is still available for a backup of that device.
  to.set(from.subarray(0x32c, 0x330), 0x32c);
  for (let i = 0; i < axisCount(from); i++) {
    const at = physicalAxisBase(i);
    copy(at, 3);
    copy(at + 1, 0xf);
    copy(at + 3, 7);
    to.set(from.subarray(at + 4, at + 7), at + 4);
    copy(at + 7, 0x1f);
  }
}

export function importSettings(current: Uint8Array, incoming: Uint8Array, mode: ImportMode) {
  const refusal = writeRefusal(current, incoming);
  if (refusal) throw new Error(refusal);
  if (mode === 'full') return incoming.slice();
  // Preserve mode selects all supported sections. Only a full restore
  // brings across undocumented tables, unused tails and USB identity.
  const parts = mode === 'preserve' ? Object.keys(PROFILE_PARTS) : mode;
  const copy = current.slice();
  for (const r of REGIONS) {
    if (r.start >= copy.length) continue;
    if (r.start === 0x800 && !hasButtonExtension(current)) continue;
    if (parts.some(p => p === r.group)) {
      if (r.start === 0x3b0) {
        // Retain the spare mask bits and any storage beyond the last rule
        // supported by this generation and firmware.
        for (let i = r.start; i < LED_EVENTS_AT; i++) copy[i] = (current[i] & 0xc0) | (incoming[i] & 0x3f);
        copy.set(incoming.subarray(LED_EVENTS_AT, LED_EVENTS_AT + ledCount(current) * LED_EVENT_SIZE), LED_EVENTS_AT);
        continue;
      }
      // Only key delay, encoder reporting and trim timing are global here.
      // Grip-specific fields are handled below.
      if (r.start === 0x31c) { copy[0x327] = incoming[0x327]; continue; }
      // Keep unknown bits in each four-byte Boolean extension local.
      if (r.start === 0x6ba) {
        for (let i = 0; i < LOGIC_COUNT; i++) copyLogicExtension(copy, i, incoming);
        continue;
      }
      copy.set(incoming.subarray(r.start, r.end + 1), r.start);
    }
  }
  // Some settings live outside their main table. Select the fields individually
  // so a lighting import cannot change FA0 timing (and vice versa).
  const shared = (part: Part, at: number, mask: number) => {
    if (at >= copy.length) return;
    const source = parts.includes(part) ? incoming : current;
    copy[at] = (copy[at] & ~mask) | (source[at] & mask);
  };
  const fw = firmwareWord(current);
  if (fw >= 0x1900) {
    shared('ext', 0x31c, fw >= 0x219f ? 0xe0 : 0xff);
    shared('ext', 0x31d, 0xff);
    shared('ext', 0x321, 0x80);
    shared('ext', 0x322, 0xff);
    shared('ext', 0x323, 3);
  }
  if (fw >= 0x1940) {
    shared('ext', 0x328, 0xff);
    shared('ext', 0x329, fw >= 0x219f ? 0x3f : 0xff);
    if (fw < 0x219f) shared('ext', 0x32a, 0x1f);
  }
  if (current.length !== CLASSIC_SIZE) {
    shared('leds', 0x5e0, 0x78);
    shared('leds', 0x10, 0x38);
  }
  shared('axes', 0xd, 0xff);
  if (parts.includes('options') && current.length > 0x600) {
    for (let at = 0x5f0; at < 0x600; at += 2) {
      if (!hasButtonExtension(current)) copy[at] = current[at];
      const mask = hasButtonExtension(current) ? 0x0f : 0;
      copy[at + 1] = (current[at + 1] & ~mask) | (incoming[at + 1] & mask);
    }
  }
  keepCalibration(current, copy);
  return withFixedCrc(copy);
}

export function changesByArea(before: Uint8Array, after: Uint8Array) {
  return REGIONS.map(({ name, start, end }) => {
    const offsets: number[] = [];
    for (let i = Math.max(start, 8); i <= end && i < before.length; i++) if (before[i] !== after[i]) offsets.push(i);
    return { name, start, offsets };
  }).filter(group => group.offsets.length);
}
