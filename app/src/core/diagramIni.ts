import { ACTION_LIMIT, actionLabel, layerAction, needsReview, type BindingRow, type Route, type Sheet } from './bindings';
import { decodeIniText, unicodeIniFile, type IniEncoding } from './iniText';

export const DIAGRAM_LIMIT = 256 * 1024;
type Labels = Map<number, string>;
export interface DiagramLabels {
  diagrams: Map<number, Labels>;
  axes: Labels;
}
export type DiagramNumbering = 'guide' | 'shifted';

/** Older VKBDevCfg builds use [Diagram] followed by [Diagram2]–[Diagram7].
 * Later ones can store [Axes] alongside the primary diagram. Device and
 * profile IDs, font settings and unrelated INI sections do not get imported. */
export function readDiagram(bytes: Uint8Array, encoding: IniEncoding = 'auto'): DiagramLabels {
  if (!bytes.length || bytes.length > DIAGRAM_LIMIT) throw new Error('Choose a diagram INI file up to 256 KiB.');
  const text = decodeIniText(bytes, encoding);
  if (text.includes('\0')) throw new Error('Choose a text INI file with diagram labels.');
  const diagrams = new Map<number, Labels>(), axes: Labels = new Map();
  const sections = new Set<number>();
  let current: Labels | undefined, seen = new Set<number>();
  for (const source of text.split(/\r\n?|\n/)) {
    const line = source.trim();
    if (!line || line[0] === ';' || line[0] === '#') continue;
    if (line.startsWith('[')) {
      const match = /^\[(?:Diagram([2-7]?)|Axes)\]$/i.exec(line);
      current = undefined;
      if (!match) {
        if (/^\[(?:Diagram\d*|Axes)\b/i.test(line)) throw new Error('Unknown diagram section. Check the section number.');
        continue;
      }
      const n = match[1] === undefined ? 0 : Number(match[1] || 1);
      if (sections.has(n)) throw new Error('The INI repeats a diagram or axes section.');
      sections.add(n);
      seen = new Set();
      if (!n) current = axes;
      else { current = new Map(); diagrams.set(n, current); }
      continue;
    }
    if (!current) continue;
    const axis = current === axes;
    const match = /^(Line|Axis)(\d{1,3})\s*=(.*)$/i.exec(line);
    if (!match || axis !== /^axis/i.test(match[1])) {
      if (/^(?:line|axis)/i.test(line)) throw new Error('Check the line and axis labels in this diagram.');
      continue;
    }
    const number = Number(match[2]);
    if (number < 1 || number > (axis ? 16 : 128)) throw new Error('Diagram fields can refer to Line1–128 and Axis1–16.');
    if (seen.has(number)) throw new Error('A diagram field appears more than once.');
    seen.add(number);
    const name = match[3].trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    if (!name) continue;
    if (name.length > 512 || /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(name))
      throw new Error('Invalid diagram label. Check the text encoding and remove hidden characters.');
    current.set(number, name);
  }
  for (const [n, list] of diagrams) if (!list.size) diagrams.delete(n);
  if (!diagrams.size && !axes.size) throw new Error('No Line or Axis labels in [Diagram], [Diagram2]–[Diagram7] or [Axes].');
  return { diagrams, axes };
}

export interface DiagramEntry {
  field: string;
  value: string;
  route?: Route;
  current?: string;
  label: string;
  issue?: string;
}

const byField = (a: [number, string], b: [number, string]) => a[0] - b[0];

export function previewDiagram(rows: BindingRow[], sheet: Sheet, data: DiagramLabels,
  section: number, layer: number, numbering: DiagramNumbering, includeAxes: boolean) {
  const entries: DiagramEntry[] = [];
  const add = (list: Labels, axis: boolean) => {
    const available = rows.filter(r => r.kind === (axis ? 'Axis' : 'Line'));
    for (const [number, value] of [...list].sort(byField)) {
      const field = (axis ? 'Axis' : 'Line') + number;
      const n = !axis && numbering === 'shifted' ? number - 1 : number;
      const row = available.find(r => r.number === n);
      const route = row?.routes[axis ? 0 : layer];
      const label = !row ? 'No matching line' : row.kind + ' ' + n +
        (axis || row.control === 'Line ' + n ? '' : ' · ' + row.control);
      const current = route && sheet.actions[route.key]?.action;
      const issue = !route || route.missing ? 'Unavailable in this profile' :
        value.length > ACTION_LIMIT ? 'Longer than ' + ACTION_LIMIT + ' characters' :
        current === value && !needsReview(sheet, route) ? 'Already on sheet' : undefined;
      entries.push({ field, value, route, current, label, issue });
    }
  };
  const lines = data.diagrams.get(section);
  if (lines) add(lines, false);
  if (includeAxes) add(data.axes, true);
  return entries;
}

export function applyDiagram(sheet: Sheet, entries: DiagramEntry[], selected: ReadonlySet<string>): Sheet {
  const actions = { ...sheet.actions };
  const pending = new Set(selected);
  for (const { field, value, issue, route, current } of entries) {
    if (!pending.delete(field)) continue;
    if (issue || !route || route.missing || sheet.actions[route.key]?.action !== current)
      throw new Error('The sheet has changed. Check the diagram again.');
    actions[route.key] = { action: actionLabel(value), output: route.output, control: route.control };
  }
  if (pending.size || !selected.size) throw new Error('Choose a label from the current diagram.');
  return { ...sheet, actions };
}

/** A diagram holds one column of labels. Export a new Unicode file without
 * the original Windows path, device identity, profile name or unrelated INI data. */
export function diagramExport(rows: BindingRow[], sheet: Sheet, layer: number, numbering: DiagramNumbering) {
  const lines: string[] = [], axes: string[] = [], skipped: string[] = [];
  for (const row of rows) {
    const axis = row.kind === 'Axis';
    const { action, review } = layerAction(sheet, row, axis ? 0 : layer);
    if (!action) continue;
    const number = row.number + (!axis && numbering === 'shifted' ? 1 : 0);
    const label = row.kind + ' ' + row.number;
    if (review || row.routes[0].missing) skipped.push(label + ' · review the assignment');
    else if (number > (axis ? 16 : 128)) skipped.push(label + ' · outside this format');
    else if (/^(['"]).*\1$/.test(action.trim())) skipped.push(label + ' · remove surrounding quotes');
    else (axis ? axes : lines).push(row.kind + number + '=' + actionLabel(action));
  }
  const content = [...(lines.length ? ['[Diagram]', ...lines] : []), ...(axes.length ? ['[Axes]', ...axes] : [])];
  const count = lines.length + axes.length;
  return { count, skipped, content, file: count ? unicodeIniFile(content.join('\r\n') + '\r\n') : undefined };
}
