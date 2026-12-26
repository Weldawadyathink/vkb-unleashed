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
  const channels = [];
  for (let i = 8; i < 16; i++) {
    const info = axisInfo(original, i);
    if (info.enabled && info.visible) channels.push({ index: i, name: info.name, max: info.max });
  }
  return matchAxes(channels, formats ?? reportFormats(layout.collections), count, false);
}

type Channel = { index: number; name: string; max: number };

export function matchAxes(channels: Channel[], formats: ReportFormat[], count: number, includePrimary: boolean) {
  const extra = new Map<number, ExtraReport>();
  const reports = formats.filter(f => f.direction === 'Input');
  const primary = reports.filter(f => f.id === 1);
  if (primary.length !== 1 || !primary[0].accessible || !game.has(primary[0].usage)) return extra;
  // Report 8 carries service data and 12 carries virtual button state.
  // A duplicate ID cannot be distinguished by a WebHID input callback.
  const controllers = reports.filter(f => f.accessible && game.has(f.usage) &&
    Number.isInteger(f.id) && f.id >= (includePrimary ? 1 : 2) && f.id <= 255 && f.id !== 8 && f.id !== 12 &&
    f.fields.some(field => field.kind === 'axis'));
  if (!controllers.length || controllers.filter(c => c.id !== 1).length > count) return extra;
  const enabled = new Map<string, Channel[]>();
  for (const info of channels) {
    const name = usage[info.name] ?? info.name;
    const indexes = enabled.get(name);
    if (indexes) indexes.push(info);
    else enabled.set(name, [info]);
  }
  for (const [name, indexes] of enabled) {
    if (indexes.length !== 1) continue;
    const { index, max } = indexes[0];
    const matches = controllers.flatMap(report => report.fields.filter(f => f.kind === 'axis' && f.name === name)
      .map(field => ({ report, field })));
    if (matches.length !== 1) continue;
    const { report, field } = matches[0];
    const { id } = report;
    if (reports.filter(f => f.id === id).length !== 1 ||
        field.relative || field.low !== 0 || field.high !== max ||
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
