import { axisCount, firmwareWord, withFixedCrc, writeRefusal } from './block';
import { physicalAxisBase, REGIONS } from './schema';

export interface Snapshot {
  block: Uint8Array;
  imported?: string;
  experimental?: boolean;
}

export interface History {
  past: Snapshot[];
  present: Snapshot;
  future: Snapshot[];
}

export const draft = (block: Uint8Array): History => ({ past: [], present: { block: block.slice() }, future: [] });
export const undo = ({ past, present, future }: History): History => past.length
  ? { past: past.slice(0, -1), present: past.at(-1)!, future: [present, ...future] }
  : { past, present, future };
export const redo = ({ past, present, future }: History): History => future.length
  ? { past: [...past, present], present: future[0], future: future.slice(1) }
  : { past, present, future };

export function push(history: History, next: Snapshot, coalesce = false): History {
  const { past, present } = history;
  if (present.block.every((v, i) => next.block[i] === v)) return history;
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
  const copy = mode === 'preserve' ? incoming.slice() : current.slice();
  if (Array.isArray(mode)) {
    for (const r of REGIONS) {
      if (r.start >= copy.length) continue;
      if (mode.some(p => p === r.group) || (r.start === 0x900 && mode.includes('buttons'))) {
        // Each four-byte Boolean extension has other, still unknown fields. Import only
        // the pulse enable/scale/time bits and the mode on firmware that supports it.
        if (r.start === 0x6ba) {
          const version = firmwareWord(current);
          const mask = version >= 0x2185 ? 0xff : 0x9f;
          if (version >= 0x2170) for (let at = r.start; at <= r.end; at += 4) {
            copy[at] = (current[at] & 7) | (incoming[at] & 0xf8);
            copy[at + 1] = (current[at + 1] & ~mask) | (incoming[at + 1] & mask);
          }
          continue;
        }
        copy.set(incoming.subarray(r.start, r.end + 1), r.start);
      }
    }
    // Some settings live outside their main table. Select the fields individually
    // so a lighting import cannot change FA0 timing (and vice versa).
    const shared = (part: Part, at: number, mask: number) => {
      if (at >= copy.length) return;
      const source = mode.includes(part) ? incoming : current;
      copy[at] = (copy[at] & ~mask) | (source[at] & mask);
    };
    shared('leds', 0x5e0, 0x78);
    shared('leds', 0x10, 0x38);
    shared('axes', 0xd, 0xff);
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
