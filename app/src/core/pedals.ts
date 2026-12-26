import { combineModes, partner } from './axes';
import { axisCount, isProfileSize } from './block';
import { axisInfo } from './input';
import { moduleAxisCount, moduleSlot } from './modules';
import { extensionEntry, hasExtension, owners, referencedLines } from './physical';
import { logicalAxisBase, physicalAxisBase, physicalEntry, physicalFunction, sensorType } from './schema';
import { boundedIndex } from './settings';
import { extRegisters } from './wiring';

// Axes are zero based, contact lines are one based like the T-Link router.
export interface BrakePair {
  yaw: number;
  drive: number;
  minus: number;
  plus: number;
  mode: number;
  threshold: number;
}
export interface PedalSetup extends BrakePair {
  line: number;
  precision?: number;
  axisInput?: boolean;
}

const slots = [0, 1, 2, 3, 4, 5, 6, 7];
const outputsFor = (b: Uint8Array) => Array.from({ length: axisCount(b) }, (_, i) => i);
const virtualControllers = (b: Uint8Array) => (b[0x1e] >> 3) & 7;
export const brakeModes = combineModes.slice(5, 9);
const mixing = (b: Uint8Array, i: number) => b[logicalAxisBase(i) + 5];
const percent = (b: Uint8Array, i: number) => b[logicalAxisBase(i) + 6] & 127;
const visible = (b: Uint8Array, i: number) => (b[logicalAxisBase(i)] & 48) === 48;
const enabled = (b: Uint8Array, i: number) => !!(b[logicalAxisBase(i)] & 16);

/** Both outputs use one hidden channel. Archived BlackBox examples use axes
 * 6 and 8 with yaw on 7. An MCG Ultimate lever uses 9 and 10 with yaw
 * on 7. The forcing axis field still has just three bits. */
export function brakePairs(b: Uint8Array): BrakePair[] {
  const pairs: BrakePair[] = [];
  const outputs = outputsFor(b);
  for (const minus of outputs) {
    const mix = mixing(b, minus), mode = mix >> 3, yaw = mix & 7;
    if (mode < 5 || mode > 8 || !visible(b, minus) || !enabled(b, yaw)) continue;
    const drive = axisInfo(b, minus).sensor;
    if (drive > 7 || !enabled(b, drive) || visible(b, drive) || axisInfo(b, drive).sensor !== drive) continue;
    for (const plus of outputs) {
      if (!visible(b, plus) || mixing(b, plus) !== (mix | 128) || axisInfo(b, plus).sensor !== drive ||
        new Set([plus, minus, drive, yaw]).size !== 4) continue;
      pairs.push({ drive, minus, plus, yaw, mode, threshold: percent(b, minus) });
    }
  }
  return pairs;
}

function autoTrim(b: Uint8Array, i: number, drive: number) {
  const at = physicalEntry(i);
  return b[at] === 0x33 && (b[at + 1] & (hasExtension(b) ? 135 : 7)) === drive;
}
export function brakeLines(b: Uint8Array, drive: number) {
  const result: number[] = [], owner = owners(b);
  for (let i = 0; i < 128; i++) if (owner[i] === i && autoTrim(b, i, drive)) result.push(i + 1);
  return result;
}

function assignedSensor(b: Uint8Array, drive: number) {
  for (const slot of slots) {
    const m = extRegisters(b, slot);
    if (!m.type || m.type === 31) continue;
    for (let i = 0; i < Math.min(8, moduleAxisCount(slot).read(b)); i++) {
      const [role, target] = moduleSlot(slot, i);
      if (role.read(b) && target.read(b) === drive + 1) return true;
    }
  }
  return false;
}

function sharedSensor(b: Uint8Array, drive: number, except: number[]) {
  for (let i = 0; i < axisCount(b); i++) {
    if (!except.includes(i) && enabled(b, i) && axisInfo(b, i).sensor === drive) return true;
  }
  return assignedSensor(b, drive);
}

export function pedalDefaults(b: Uint8Array, line: number): PedalSetup {
  const pairs = brakePairs(b);
  const detected = pairs.find(p => brakeLines(b, p.drive).includes(line)) ?? pairs[0];
  if (detected) {
    const lines = brakeLines(b, detected.drive);
    if (!lines.length || sensorType(b, detected.drive) !== 3) return { ...detected, line, axisInput: true };
    return { ...detected, line: lines.includes(line) ? line : lines[0] };
  }
  const candidates = slots.filter(i => visible(b, i) && axisInfo(b, i).centred);
  const yaw = candidates.find(i => axisInfo(b, i).name === 'Rudder') ?? candidates[0] ?? 0;
  const free = slots.filter(i => !enabled(b, i) && i !== yaw);
  const virtual = free.filter(i => sensorType(b, i) === 3 && !sharedSensor(b, i, []));
  const drive = virtual.includes(3) ? 3 : virtual[0] ?? 3;
  const outputs = free.filter(i => i !== drive);
  if (virtualControllers(b)) outputs.push(...outputsFor(b).filter(i => i >= 8 && !enabled(b, i)));
  return { yaw, drive, minus: outputs[0] ?? 1, plus: outputs[1] ?? 2, mode: 5, threshold: 8, line };
}

/** Prepare an independent draft. Never change yaw, sensor calibration, HID usage
 * assignments, global registers or unrelated button records in this shortcut. */
export function planPedals(b: Uint8Array, plan: PedalSetup) {
  if (!isProfileSize(b.length)) throw new Error('Choose a Classic, XT or XT2 profile.');
  const { yaw, drive, minus, plus, mode, threshold, line, precision, axisInput } = plan;
  const target = [yaw, drive, minus, plus];
  for (const i of [yaw, drive]) boundedIndex(i, 8);
  for (const i of [minus, plus]) boundedIndex(i, axisCount(b));
  if (new Set(target).size !== 4) throw new Error('Use four distinct axes for yaw, brake input and the two brake outputs.');
  if (!Number.isInteger(mode) || mode < 5 || mode > 8) throw new Error('Select a BrakeV mode.');
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 100) throw new Error('Set a percentage between 0 and 100.');
  if (!enabled(b, yaw) || !axisInfo(b, yaw).centred) throw new Error('Choose an enabled yaw axis with a centre.');
  const pairs = brakePairs(b);
  const current = pairs.find(p => p.drive === drive && [p.minus, p.plus].includes(minus) && [p.minus, p.plus].includes(plus));
  const outputs = [minus, plus];
  if (current && pairs.some(p => p !== current && (outputs.includes(p.minus) || outputs.includes(p.plus))))
    throw new Error('Several brake pairs share an output. Check each output in Axes before editing.');
  const next = b.slice(), warnings: string[] = [];
  if (outputs.some(i => i >= 8)) {
    const count = virtualControllers(b);
    if (!current && (!count || count > 3))
      throw new Error('Set up a virtual controller in Device settings before assigning outputs 9–16.');
    warnings.push('Check outputs 9–16 on the additional virtual controller in your game.');
  }
  if (axisInput) {
    if (precision !== undefined) throw new Error('Set up an optional precision button separately in Buttons.');
    if (!enabled(b, drive) || visible(b, drive) || axisInfo(b, drive).sensor !== drive)
      throw new Error('Choose an enabled, hidden input bound to its own sensor. Check its visibility and source in Axes.');
    if (!current && pairs.some(p => p.drive === drive))
      throw new Error('This input already has a brake pair. Choose both existing outputs.');
  } else {
    if (sensorType(b, drive) !== 3) throw new Error('Choose a Virtual sensor for the hidden brake input.');
    if (sharedSensor(b, drive, current ? [drive, minus, plus] : []))
      throw new Error('The brake input sensor is already assigned to a module or another output.');
  }
  if (!current && ((!axisInput && enabled(b, drive)) || outputs.some(i => enabled(b, i))))
    throw new Error(axisInput ? 'Choose unused outputs or select the existing brake pair.' :
      'Choose unused axes for the hidden input and both outputs, or select an existing brake pair.');
  const sensor = physicalAxisBase(drive);
  if (!axisInput && !current) {
    if (b[sensor + 3] & 0x60 && (b[sensor + 3] & 0x60) !== 0x60)
      throw new Error('The selected virtual sensor already trims another control.');
    // Virtual, Trimmer = Input. Retain filtering and factory calibration.
    next[sensor + 3] |= 0x60;
  } else if (!axisInput && !(b[sensor + 3] & 0x60)) warnings.push('Check the trim input on the existing brake sensor.');
  if (current && percent(b, current.plus) !== current.threshold)
    warnings.push('The existing thresholds differ. Applying this setup makes them equal.');
  for (const i of [drive, ...outputs]) {
    const at = logicalAxisBase(i);
    if ((b[at + 2] & 15) < 8) throw new Error('Set the precision on axis ' + (i + 1) + ' to 8–15 bits first.');
    if (partner(b, i) !== null || Array.from({ length: axisCount(b) }, (_, j) => partner(b, j)).includes(i))
      throw new Error('Axis ' + (i + 1) + ' shares a circular deadzone. Select an independent axis.');
    if (current || (axisInput && i === drive)) {
      if (b[at + 6] & 128 || axisInfo(b, i).centred) throw new Error('Check centre and relative mode settings on the existing brake axes.');
      if (i === drive && mixing(b, i) & 0x78) throw new Error('The hidden input already combines another axis.');
    } else {
      if (b[at + 6] & 128 || mixing(b, i) & 0x78) throw new Error('Axis ' + (i + 1) + ' already uses relative or combined motion.');
      next[at] = (i === drive ? 0x10 : 0x30) | drive;
      next[at + 3] = 0;
      next[at + 4] = 0;
    }
    if (i !== drive) {
      next[at + 5] = (mode << 3) | yaw | (i === plus ? 128 : 0);
      next[at + 6] = threshold;
    }
  }
  for (const i of outputs) {
    const name = axisInfo(next, i).name;
    // A second virtual controller can use Rot X / Rot Y independently.
    if (outputsFor(next).some(j => j !== i && (j >> 3) === (i >> 3) && visible(next, j) && axisInfo(next, j).name === name))
      throw new Error('More than one visible output uses ' + name + '. Choose a different HID usage on the Axes page.');
  }
  const result = () => ({ next, warnings, changed: next.some((v, i) => v !== b[i]), detected: !!current });
  // A grip lever or other existing input needs no button or trim edit.
  if (axisInput) return result();
  const owner = owners(b), referenced = referencedLines(b);
  function checkLine(number: number, same: (i: number) => boolean, code: number, data: number) {
    const i = boundedIndex(number - 1, 128), at = physicalEntry(i);
    if (owner[i] !== i) throw new Error('Line ' + number + ' is part of a two-line assignment.');
    if (same(i)) return;
    if (b[at] !== 0xff || (b[at + 1] & 127) !== 127) {
      throw new Error('Line ' + number + ' already has a ' + physicalFunction(b, i).kind + ' assignment. Choose another line or edit it in Buttons.');
    }
    if (referenced.has(number)) warnings.push('Line ' + number + ' is in a configured register or referenced elsewhere. Check its other uses.');
    next.set([code, data], at);
    if (hasExtension(b)) next.set([0, 0], extensionEntry(i));
  }
  // The 2.19 TinyBox example and the two public BlackBox pedals files use
  // a 64× auto-return trim. An existing custom trim speed is left intact.
  checkLine(line, i => autoTrim(b, i, drive), 0x33, 0x30 | drive);
  const additional = brakeLines(b, drive).filter(n => n !== line);
  if (additional.length) warnings.push('Also keeps the brake assignment on line ' + additional.join(', ') + '.');
  if (precision !== undefined) {
    if (precision === line) throw new Error('Use different brake and precision lines.');
    checkLine(precision, i => b[physicalEntry(i)] === 0x2a && b[physicalEntry(i) + 1] === (1 << yaw) &&
      (!hasExtension(b) || !b[extensionEntry(i)]), 0x2a, 1 << yaw);
  }
  return result();
}

/** Illustrative end states for a binary brake source. No attempt is made to
 * emulate firmware ramp timing, calibration or the physical release curve. */
export function brakePreview(pair: BrakePair, yaw: number, pressed: boolean) {
  const threshold = Math.min(100, pair.threshold) / 100;
  const value = Math.max(-1, Math.min(1, yaw));
  const travel = Math.abs(value) <= threshold ? 0 : (Math.abs(value) - threshold) / (1 - threshold);
  const drive = +pressed;
  const side = (active: boolean) => {
    if (pair.mode === 8) return active ? Math.max(drive, travel) : drive;
    if (!drive || active || !travel) return drive;
    return pair.mode === 7 ? 1 - travel : 0;
  };
  return { minus: side(value < 0), plus: side(value > 0), drive };
}
