import { BLOCK_SIZE, withFixedCrc, writeRefusal } from './block';
import { curveNumberAt, physicalAxisBase } from './schema';

// TForm17 rewrites the checkbox captions when the generation is not V20. Bits 0-7
// are the controller's partial-write mask. The last two groups are local only.
export const SECTION_NAMES = [
  'Physical axes and calibration', 'Logical axes', 'Response curves', 'Buttons and logic',
  'External devices', 'Lighting', 'Axis-to-button zones', 'Common settings and hats',
  'Detents', 'Additional profile data',
] as const;
export const FULL_SELECTION = (1 << SECTION_NAMES.length) - 1;
export const DEVICE_SECTIONS = 0xff;

const section = new Uint8Array(BLOCK_SIZE).fill(9);
const mark = (n: number, ...ranges: [number, number][]) => {
  for (const [a, b] of ranges) section.fill(n, a, b + 1);
};
mark(0, [0x7c, 0xbb], [0x65a, 0x699]);
mark(1, [0x3c, 0x7b], [0x61a, 0x659], [0x790, 0x7cf]);
mark(2, [0xd, 0xd], [0xbc, 0x10b], [0x69a, 0x6b9]);
mark(3, [0x10c, 0x30b], [0x4f0, 0x5df], [0x6ba, 0x731], [0x800, 0xaff]);
mark(4, [0x330, 0x3af]);
mark(5, [0x3b0, 0x4ef], [0x7d0, 0x7ff]);
mark(6, [0x30c, 0x31b]);
mark(7, [0xa, 0xc], [0xe, 0x3b], [0x31c, 0x32f], [0x5e0, 0x619]);
mark(8, [0xb00, 0xdb1]);

// A curve edit also enables its sensor. Anti-deadzone sits beside the curve number
// but belongs to the logical axis. Keep compound changes together across table boundaries.
const bits = new Map<number, [number, number]>([[0x10, [5, 0x38]], [0x5e0, [5, 0x78]]]);
for (let i = 0; i < 16; i++) {
  section[curveNumberAt(i) + 1] = 1;
  bits.set(physicalAxisBase(i) + 3, [2, 0x10]);
}

export function firmwareMask(before: Uint8Array, after: Uint8Array) {
  let mask = changedSections(before, after).reduce((v, n, i) => n ? v | (1 << i) : v, 0);
  if (before[0xd] !== after[0xd]) mask |= 128;
  for (let i = 0; i < 16; i++) {
    const eq = physicalAxisBase(i) + 3;
    if ((before[eq] ^ after[eq]) & 0x10) mask |= 1;
  }
  return mask;
}

export function changedSections(before: Uint8Array, after: Uint8Array) {
  const counts = SECTION_NAMES.map(() => 0);
  for (let i = 10; i < section.length; i++) {
    const delta = before[i] ^ after[i];
    if (!delta) continue;
    const shared = bits.get(i);
    if (shared && (delta & shared[1])) counts[shared[0]]++;
    if (!shared || (delta & ~shared[1])) counts[section[i]]++;
  }
  return counts;
}

/** Always compose the requested settings locally, even when the controller also receives a mask. */
export function composeSections(current: Uint8Array, draft: Uint8Array, selection: number) {
  const refusal = writeRefusal(current, draft);
  if (refusal) throw new Error(refusal);
  if (!Number.isInteger(selection) || selection < 0 || selection > FULL_SELECTION) throw new Error('Invalid section selection.');
  const out = current.slice();
  for (let i = 10; i < out.length; i++) {
    if (current[i] === draft[i]) continue;
    const shared = bits.get(i);
    let mask = selection & (1 << section[i]) ? 255 : 0;
    if (shared) mask = (mask & ~shared[1]) | (selection & (1 << shared[0]) ? shared[1] : 0);
    out[i] = (draft[i] & mask) | (current[i] & ~mask);
  }
  return withFixedCrc(out);
}
