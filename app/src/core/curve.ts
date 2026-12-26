// Response curves, as people think of them: "soften the centre a bit", not ten gain bytes.
//
// The stick stores a curve as ten bytes, one per 10 % of travel. Each is a gain: output = input x byte / 128, so 0x80
// means "unchanged". Between points the firmware interpolates the gain (seen on hardware). A curve applies to a
// physical axis when its Eq bit is set; the axis uses the curve with its own number unless told otherwise.
import { axisCount, CLASSIC_SIZE, hasButtonExtension } from './block';
import { CURVE_COUNT, CURVE_POINTS, PHYSICAL_AXIS, curveBase, curveNumberAt, extensionEntry, physicalAxisBase, physicalEntry, physicalOwners, readField, setBits, writeField } from './schema';
import { boundedIndex, choice, flag, verified } from './settings';

const EQ = PHYSICAL_AXIS.find((f) => f.key === 'eq')!;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The ten points for a shape from -100 to 100. Positive softens the centre (the classic "expo": small movements do
 * less, full travel still reaches full output); negative sharpens it; 0 is a straight line.
 */
export function curvePoints(shape: number): number[] {
  if (!Number.isInteger(shape) || Math.abs(shape) > 100) throw new RangeError('Select a curve strength from −100 to 100.');
  const k = (Math.abs(shape) / 100) * 0.9;
  return [...Array(CURVE_POINTS).keys()].map((i) => {
    const x = (i + 1) / CURVE_POINTS;
    return clamp(Math.round(128 * (shape >= 0 ? 1 - k + k * x * x : 1 + k * (1 - x * x))), 1, 255);
  });
}

export const CURVE_PRESETS = [
  { name: 'Straight (no curve)', shape: 0 },
  { name: 'Soft centre', shape: 35 },
  { name: 'Softer centre', shape: 60 },
  { name: 'Softest centre', shape: 85 },
  { name: 'Sharp centre', shape: -40 },
];

/** Output (0–1) for an input (0–1) under the given points. */
export function curveOutput(points: number[], x: number): number {
  const at = x * CURVE_POINTS - 1;                           // position among the points; the first sits at 10 %
  const i = clamp(Math.floor(at), 0, CURVE_POINTS - 2), t = clamp(at - i, 0, 1);
  const gain = at <= 0 ? points[0] : points[i] + (points[i + 1] - points[i]) * t;
  return clamp((x * gain) / 128, 0, 1);
}

/** Find intervals where more travel can produce less output. On each
 * segment the gain is linear, so output is a quadratic. A negative slope
 * at its right end matters only below the 100% output clamp. */
export function fallingIntervals(points: number[]) {
  const falling: number[] = [];
  for (let i = 1; i < CURVE_POINTS; i++) {
    const end = i + 1, gain = points[i], delta = gain - points[i - 1];
    if (gain + end * delta < 0 && end * gain < CURVE_POINTS * 128) falling.push(i * 10);
  }
  return falling;
}

// Cache names independently of sensor state. Live input may redraw the graph every frame.
const shapes = new Map<string, number>();
for (let s = -100; s <= 100; s++) shapes.set(curvePoints(s).join(), s);
export const storedShape = (points: number[]) => shapes.get(points.join()) ?? null;
const indices = Array.from({ length: CURVE_COUNT }, (_, i) => i);

export const curveChoice = (n: number) => choice('Assigned curve', curveNumberAt(n), 0, 4,
  [n < CURVE_COUNT ? 'Auto · ' + (n + 1) : 'Auto · unassigned', ...indices.map(i => 'Curve ' + (i + 1))], verified);

export const curveMode = (index: number) => flag('99% mode', 0xd, boundedIndex(index, CURVE_COUNT),
  { hint: 'Stored per curve. The effect on output is unverified.' });

/** A slot above eight cannot use its own number in a standard 4 KiB block. */
export function curveSlot(b: Uint8Array, sensor: number) {
  boundedIndex(sensor, axisCount(b));
  if (b.length === CLASSIC_SIZE) return sensor;
  const assigned = b[curveNumberAt(sensor)] & 15;
  const index = assigned ? assigned - 1 : sensor;
  return index < CURVE_COUNT ? index : null;
}

function selected(b: Uint8Array, sensor: number) {
  const index = curveSlot(b, sensor);
  if (index === null) throw new Error('Assign curve 1–8 before editing this sensor.');
  return curveBase(index);
}

export const curveOn = (b: Uint8Array, n: number) => !!readField(b, physicalAxisBase(n), EQ);
export const setCurveOn = (b: Uint8Array, n: number, on: boolean) => {
  if (on) selected(b, n);
  writeField(b, physicalAxisBase(n), EQ, +on);
};

export function curveUsers(b: Uint8Array, index: number) {
  boundedIndex(index, CURVE_COUNT);
  return Array.from({ length: axisCount(b) }, (_, i) => i).filter(i => curveOn(b, i) && curveSlot(b, i) === index);
}

export type CurveSwitch = { line: number; sensor: number; numbered: boolean; alternate: boolean };

/** A switch can enable a stored curve even if no sensor currently has Eq on.
 * CrV follows the sensor's assigned slot. CrV2 names a slot per sensor.
 * Only its first sensor is zero-based. Additional sensor zero means off. */
export function curveSwitches(b: Uint8Array) {
  const result = indices.map((): CurveSwitch[] => []);
  const owner = physicalOwners(b);
  const extra = hasButtonExtension(b);
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== i) continue;
    const line = i + 1, at = physicalEntry(i), code = b[at], data = b[at + 1];
    if (code === 0x2a || code === 0x2b) {
      const mask = data | (extra ? b[extensionEntry(i)] << 8 : 0);
      for (let n = 0; n < axisCount(b); n++) {
        if (!(mask & (1 << n))) continue;
        const curve = curveSlot(b, n);
        if (curve !== null) result[curve].push({ line, sensor: n + 1, numbered: false, alternate: code === 0x2b });
      }
    } else if (code === 0x68) {
      for (let j = 0; j < (extra ? 3 : 1); j++) {
        const value = j ? b[extensionEntry(i) + j - 1] : data;
        const sensor = (value & 15) + (j ? 0 : 1);
        if (sensor) result[(value >> 4) & 7].push({ line, sensor, numbered: true, alternate: !!(data & 128) });
      }
    }
  }
  return result;
}

export function curveState(b: Uint8Array, sensor: number) {
  const index = curveSlot(b, sensor), on = curveOn(b, sensor);
  const points = index === null ? [] : [...b.subarray(curveBase(index), curveBase(index) + CURVE_POINTS)];
  return { index, on, points, shape: !on ? 0 : storedShape(points) };
}

export function validateGains(points: number[]) {
  if (!Array.isArray(points) || points.length !== CURVE_POINTS ||
      Array.from(points).some(v => !Number.isInteger(v) || v < 0 || v > 255)) {
    throw new Error('A curve needs ten integer gains from 0 to 255.');
  }
}

/** Store only the gains. Pasting from another stick keeps the destination's Eq flag. */
export function storeGains(b: Uint8Array, n: number, points: number[]) {
  validateGains(points);
  b.set(points, selected(b, n));
}

export function setGains(b: Uint8Array, n: number, points: number[]) {
  storeGains(b, n, points);
  setCurveOn(b, n, true);
}

/** Copy stored gains and the curve flag before switching the sensor to the new slot. */
export function copyCurve(b: Uint8Array, n: number, target: number) {
  if (b.length === CLASSIC_SIZE) throw new Error('This profile has a fixed curve for each sensor.');
  const source = curveSlot(b, n);
  if (source === null) throw new Error('Choose a source curve.');
  if (source === target) throw new Error('Choose a different curve.');
  const users = curveUsers(b, target);
  if (users.length) throw new Error('Curve already active on sensor ' + users.map(i => i + 1).join(', ') + '.');
  const trigger = curveSwitches(b)[target][0];
  if (trigger) throw new Error('Curve controlled by button line ' + trigger.line + '.');
  b.copyWithin(curveBase(target), curveBase(source), curveBase(source) + CURVE_POINTS);
  setBits(b, 0xd, target, 1, (b[0xd] >> source) & 1);
  curveChoice(n).write(b, target === n ? 0 : target + 1);
}

/** Change the assigned curve in place. A zero shape disables processing and keeps the stored points. */
export function setCurveShape(b: Uint8Array, n: number, shape: number) {
  if (shape === 0) setCurveOn(b, n, false);
  else setGains(b, n, curvePoints(shape));
}

export function setGain(b: Uint8Array, sensor: number, point: number, value: number) {
  const at = selected(b, sensor) + boundedIndex(point, CURVE_POINTS);
  boundedIndex(value, 256);
  setCurveOn(b, sensor, true);
  b[at] = value;
}

export function outputGain(i: number, output: number) {
  if (!Number.isFinite(output) || output < 0 || output > 1) throw new RangeError('Invalid curve output.');
  const x = (boundedIndex(i, CURVE_POINTS) + 1) / CURVE_POINTS;
  return clamp(Math.round((128 * output) / x), 0, 255);
}

export function setCurvePoint(b: Uint8Array, n: number, i: number, output: number) {
  setGain(b, n, i, outputGain(i, output));
}

/** Sample a quadratic or cubic Bezier response with fixed endpoints and equally spaced X handles. */
export function linkedCurve(first: number, second?: number) {
  for (const v of second === undefined ? [first] : [first, second]) boundedIndex(v, 101);
  return Array.from({ length: CURVE_POINTS }, (_, i) => {
    const x = (i + 1) / CURVE_POINTS, t = 1 - x;
    const gain = second === undefined ? 2 * t * first / 100 + x :
      3 * t * t * first / 100 + 3 * t * x * second / 100 + x * x;
    return clamp(Math.round(gain * 128), 0, 255);
  });
}

export function gainCsv(points: number[]) {
  return ['travel_percent,gain', ...points.map((v, i) => [(i + 1) * 10, v].join(','))].join('\r\n') + '\r\n';
}

export function parseGains(text: string) {
  const rows = text.trim().split(/\r?\n/);
  if (rows[0]?.trim() === 'travel_percent,gain') rows.shift();
  if (rows.length !== CURVE_POINTS) throw new Error('Choose a CSV with ten travel and gain pairs.');
  return rows.map((row, i) => {
    const pair = row.trim().match(/^(\d+)\s*,\s*(\d+)$/);
    if (!pair || +pair[1] !== (i + 1) * 10 || +pair[2] > 255)
      throw new Error('Expected ' + (i + 1) * 10 + '% travel followed by a gain from 0 to 255.');
    return +pair[2];
  });
}
