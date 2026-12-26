import { storedShape, validateGains } from './curve';
import { CURVE_COUNT, CURVE_POINTS, getBits } from './schema';
import { boundedIndex } from './settings';
import { checkPair, ngAxis, ngCurve, ngVirtual } from './v20';
import { buttonRecord, ngFunction, type NgTable } from './v20Buttons';

type Assignment = { axis: number; enabled: boolean; outputs: number[] };
type Switch = { table: NgTable; line: number; kind: 1 | 2; axis: number };
export type CurveUsage = { assigned: Assignment[]; switches: Switch[] };

export function ngCurveState(b: Uint8Array, index: number) {
  const base = ngCurve(index);
  const points = Array.from(b.subarray(base, base + CURVE_POINTS));
  return { points, shape: storedShape(points), on: true };
}

export function ngAssignedCurve(b: Uint8Array, sensor: number) { return b[ngVirtual(sensor) + 1] & 7; }

/** Crv1 uses the curve stored on each axis. Crv2 stores a curve number
 * with each of its two axis references. Zero turns that reference off. */
export function ngCurveUses(data: Uint8Array) {
  const b = checkPair(data);
  const use = Array.from({ length: CURVE_COUNT }, (): CurveUsage => ({ assigned: [], switches: [] }));
  const outputs = Array.from({ length: 32 }, (): number[] => []);
  for (let i = 0; i < 32; i++) {
    const output = b[ngAxis(i)];
    if (output & 32) outputs[output & 31].push(i + 1);
  }
  for (let i = 0; i < 32; i++) {
    const enabled = !!(b[ngVirtual(i) + 1] & 8);
    use[ngAssignedCurve(b, i)].assigned.push({ axis: i + 1, enabled, outputs: outputs[i] });
  }
  for (const table of ['contact', 'layer'] as const) {
    for (let i = 0; i < 128; i++) {
      if (ngFunction(b, table, i) !== 'curves') continue;
      const at = buttonRecord(table, i), mode = b[at] & 3;
      if (mode > 1) continue;
      // Crv1 has three consecutive five-bit fields. Crv2 has two bytes
      // with an axis and a curve each. Never interpret one as the other.
      for (let slot = 0; slot < (mode ? 2 : 3); slot++) {
        const p = at + 1 + slot;
        const axis = mode ? b[p] & 31 : getBits(b, at + 1, slot * 5, 5);
        if (!axis) continue;
        const curve = mode ? b[p] >> 5 : ngAssignedCurve(b, axis - 1);
        use[curve].switches.push({ table, line: i + 1, axis, kind: mode ? 2 : 1 });
      }
    }
  }
  return use;
}

export const inUse = (usage: CurveUsage) => usage.assigned.some(a => a.enabled) || !!usage.switches.length;

export function describeNgCurve(usage: CurveUsage) {
  const active = usage.assigned.filter(a => a.enabled).map(a => a.axis);
  const lines = [...new Set(usage.switches.map(s => (s.table === 'contact' ? 'physical ' : 'virtual ') + s.line))];
  const summary: string[] = [];
  if (active.length) summary.push('Virtual axes ' + active.join(', '));
  if (lines.length) summary.push('Switches on ' + lines.slice(0, 8).join(', ') +
    (lines.length > 8 ? ' and ' + (lines.length - 8) + ' more' : ''));
  return summary.join(' · ') || 'No known active assignment';
}

export function setNgGains(b: Uint8Array, index: number, points: number[]) {
  validateGains(points);
  checkPair(b).set(points, ngCurve(index));
}

export function setNgGain(b: Uint8Array, index: number, point: number, gain: number) {
  const at = ngCurve(index) + boundedIndex(point, CURVE_POINTS);
  checkPair(b)[at] = boundedIndex(gain, 256);
}

export function copyNgCurve(b: Uint8Array, source: number, target: number) {
  const from = ngCurve(source), to = ngCurve(target);
  if (source === target) throw new Error('Choose a different curve.');
  if (inUse(ngCurveUses(b)[target])) throw new Error('The target curve is enabled or used by a button.');
  b.copyWithin(to, from, from + CURVE_POINTS);
}
