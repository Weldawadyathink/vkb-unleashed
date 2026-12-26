import { assignments } from './assignments';
import { rowSends, type Layer } from './chart';
import { extDevice } from './schema';
import { extRegisters, type Control } from './wiring';

export interface MapLine {
  line: number;
  name: string;
  output: string;
  changed: boolean;
  active: boolean;
  search: string;
}
export interface MapGroup {
  id: string;
  name: string;
  slot?: number;
  sem: boolean;
  lines: MapLine[];
}

/** Retain register ownership for unnamed contacts and keep repeated modules distinct. */
export function mapGroups(block: Uint8Array, original: Uint8Array, controls: Map<number, Control>, layer: Layer) {
  const claims = new Map<number, number>();
  const modules = Array.from({ length: 8 }, (_, slot) => {
    const { type, first, count } = extRegisters(block, slot);
    const start = (first - 1) * 8;
    if (type) for (let n = start + 1; n <= Math.min(128, start + count * 8); n++) {
      claims.set(n, claims.has(n) ? -1 : slot);
    }
    return extDevice(block, slot);
  });
  const groups = new Map<string, MapGroup>();
  for (const row of assignments(block, original, controls)) {
    const line = row.i + 1;
    const claimed = claims.get(line);
    const slot = claimed !== undefined && claimed >= 0 ? claimed : undefined;
    const module = slot !== undefined ? modules[slot] : undefined;
    const id = claimed === -1 ? 'Overlapping modules' : module ? 'slot-' + slot : row.wired?.owner ?? 'Other lines';
    const title = module ? (row.wired && row.wired.owner !== 'USB label' && row.wired.owner !== 'Local name' ? row.wired.owner : module.name) : id;
    if (!groups.has(id)) groups.set(id, { id, name: title, slot, sem: module?.type === 13, lines: [] });
    const send = rowSends(block, line, layer);
    const name = row.wired?.name ?? (row.job === 'Button' ? 'Line ' + line : row.job);
    const output = send.text + (send.via === line ? '' : ' · via ' + send.via);
    groups.get(id)!.lines.push({ line, name, output, changed: row.changed, active: row.active,
      search: [title, row.text, name, output].join(' ').toLowerCase() });
  }
  return [...groups.values()];
}
