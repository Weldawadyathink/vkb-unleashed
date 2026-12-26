import { axisCount, isProfileSize } from './block';
import { reportFormats, type Field, type ReportFormat } from './hidFields';
import { axisInfo } from './input';
import type { Transport } from './protocol';

export type ExtraReport = { bytes: number; axes: { index: number; field: Field }[] };
const usage: Record<string, string> = { 'Rot X': 'Rx', 'Rot Y': 'Ry', 'Rot Z': 'Rz', Flaps: 'Wing flaps' };
const game = new Set(['Joystick', 'Gamepad', 'Multi-axis controller', 'Flight simulation', 'Flight control stick', 'Flight stick']);

/** The primary NJoy32 slots have a fixed layout. For the second bank, use
 * the actual descriptor. Never deduce the field offset or controller from
 * an output number, or use the first occurrence of a repeated axis. */
export function extraOutputs(original?: Uint8Array, layout?: Transport['inputLayout'], formats?: ReportFormat[]) {
  const extra = new Map<number, ExtraReport>();
  if (!original || !isProfileSize(original.length) || axisCount(original) < 16 || !layout?.collections ||
      layout.vendorId !== 0x231d) return extra;
  const count = (original[0x1e] >>> 3) & 7;
  if (count < 1 || count > 3) return extra;
  const reports = (formats ?? reportFormats(layout.collections)).filter(f => f.direction === 'Input');
  const controllers = reports.filter(f => f.accessible && game.has(f.usage) && f.id > 1 && f.id !== 8 && f.id !== 12 &&
    f.fields.some(field => field.kind === 'axis'));
  // Report 8 is service data and 12 carries virtual button state. A
  // duplicate ID cannot be distinguished by a WebHID input callback.
  if (!controllers.length || controllers.length > count || !reports.some(f => f.id === 1 && f.accessible)) return extra;
  const enabled = new Map<string, number[]>();
  for (let i = 8; i < 16; i++) {
    const info = axisInfo(original, i);
    if (!info.enabled || !info.visible) continue;
    const name = usage[info.name] ?? info.name;
    const indexes = enabled.get(name);
    if (indexes) indexes.push(i);
    else enabled.set(name, [i]);
  }
  for (const [name, indexes] of enabled) {
    if (indexes.length !== 1) continue;
    const index = indexes[0];
    const matches = controllers.flatMap(report => report.fields.filter(f => f.kind === 'axis' && f.name === name)
      .map(field => ({ report, field })));
    if (matches.length !== 1) continue;
    const { report, field } = matches[0];
    const { id } = report;
    if (reports.filter(f => f.id === id).length !== 1 ||
        field.relative || field.low !== 0 || field.high !== axisInfo(original, index).max ||
        field.width > 16 || field.high >= 2 ** field.width) continue;
    let selected = extra.get(id);
    if (!selected) {
      selected = { bytes: Math.ceil(report.bits / 8), axes: [] };
      extra.set(id, selected);
    }
    selected.axes.push({ index, field });
  }
  return extra;
}
