// Telling one stick's configuration from another's.
//
// A profile carries no name or serial number, and sticks of one family share a type id. Two things in the
// block do belong to a particular stick: the calibration its sensors were measured with, and the grip or
// module it has attached.
import { axisCount } from './block';
import { extDevice, physicalAxisBase } from './schema';

/** KdHi, KdLo and the 13-bit bias of a physical axis: the per-unit calibration values. */
const calibration = (b: Uint8Array, n: number) => {
  const at = physicalAxisBase(n);
  return [b[at + 4], b[at + 5], (b[at + 6] | (b[at + 7] << 8)) & 0x1fff];
};
const calibrated = (c: number[]) => c[0] !== 0xff || c[1] !== 0xff;          // an unused slot holds FF FF

const attached = (b: Uint8Array) =>
  [...Array(8).keys()].map((k) => extDevice(b, k)).filter((d) => d.type !== 0).map((d) => d.name).join(' + ') || 'nothing attached';

/** Reasons to think `incoming` was not saved from the stick that holds `stick`. Empty when nothing says so. */
export function foreignSigns(stick: Uint8Array, incoming: Uint8Array): string[] {
  const signs: string[] = [];
  const [here, there] = [attached(stick), attached(incoming)];
  if (here !== there) signs.push(`It is set up for a different grip: ${there}, where this stick has ${here}.`);
  let axes = 0;
  for (let n = 0; n < Math.min(axisCount(stick), axisCount(incoming)); n++) {
    const a = calibration(stick, n), b = calibration(incoming, n);
    if ((calibrated(a) || calibrated(b)) && a.some((v, i) => v !== b[i])) axes++;
  }
  if (axes)
    signs.push(`Its calibration differs from this stick’s on ${axes} ${axes === 1 ? 'axis' : 'axes'}. Calibration is measured for each stick, ` +
      'so the profile was saved from another one — or from this one before it was last calibrated.');
  return signs;
}

export interface Model { hand: 'left' | 'right' | null; mount: 'standard' | 'omni' | null }

/**
 * Which hand a Gladiator is built for, and whether it sits on an Omni Throttle adapter.
 * Check all eight external devices. A left NXT profile can leave the first (right) slot disabled and put
 * the grip in the second. Conflicting grip records do not identify a single hand. The mount only shows in USB:
 * 0x0200 / 0x0201 for a standard stick, 0x3200 / 0x3201 with Omni firmware.
 */
export function stickModel(block: Uint8Array, productId?: number): Model {
  let right = false, left = false;
  for (let slot = 0; slot < 8; slot++) {
    const grip = extDevice(block, slot).type;
    if (grip === 8 || grip === 26 || grip === 28) right = true;
    if (grip === 9 || grip === 27 || grip === 29) left = true;
  }
  const gladiator = productId !== undefined && (productId < 0x600 || productId === 0x3200 || productId === 0x3201) && productId >= 0x200;
  const hand = left && right ? null : left ? 'left' : right ? 'right' :
    gladiator ? (productId! & 1 ? 'left' : 'right') : null;
  const mount = productId === 0x3200 || productId === 0x3201 ? 'omni' : gladiator ? 'standard' : null;
  return { hand, mount };
}
