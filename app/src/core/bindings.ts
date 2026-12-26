import { csvCell, type DeviceReport } from './report';

/** Sheet keys refer to one-based physical contacts and logical axes, never USB serials. */
export interface Binding {
  control: string;
  output: string;
  action: string;
}

export interface Sheet {
  title: string;
  notes: string;
  actions: Record<string, Binding>;
}

export interface Route {
  key: string;
  layer: number;
  control: string;
  output: string;
  missing: boolean;
}

export interface BindingRow {
  kind: 'Axis' | 'Line';
  number: number;
  control: string;
  source: string;
  active: boolean;
  routes: Route[];
}

export const SHEET_LIMIT = 1024 * 1024;
export const TITLE_LIMIT = 72;
export const NOTE_LIMIT = 600;
export const ACTION_LIMIT = 96;
export const LAYERS = ['Normal', 'Shift 1', 'Shift 2'];
export const emptySheet = (): Sheet => ({ title: '', notes: '', actions: {} });

export function bindingRows(report: DeviceReport): BindingRow[] {
  const result: BindingRow[] = [];
  // Missing axes stay available for review after moving to a smaller profile.
  const ng = report.format === 'V20';
  const controlFor = (label: string) => {
    if (!ng) return label;
    // All 24 unit ranges can overlap. Keep the whole list within the
    // portable 256-character label limit, even in that case.
    const name = label.length < 240 ? label : label.replace(/Unit (\d+) · (?:Button|Axis) (\d+)/g, 'U$1.$2').replaceAll(' / ', '/');
    return 'V20 · ' + name;
  };
  for (let i = 0; i < 32; i++) {
    const a = report.axes[i];
    const output = a ? [a.usage, a.mode].filter(Boolean).join(' · ') : 'Unavailable';
    const control = 'Axis ' + (i + 1);
    result.push({ kind: 'Axis', number: i + 1, control, source: a ? ng ? a.sensor : 'Sensor ' + a.sensor : '', active: !!a?.active,
      routes: [{ key: 'a' + (i + 1), layer: 0, control: controlFor(a ? control + ' · ' + a.sensor : control), output, missing: !a }] });
  }
  for (const b of report.buttons) {
    const control = b.control || 'Line ' + b.number;
    const label = controlFor([control, b.source].filter(Boolean).join(' · '));
    result.push({ kind: 'Line', number: b.number, control, source: b.source, active: b.active,
      routes: [b.normal, b.shift1 || b.normal, b.shift2 || b.normal].map((output, layer) => ({
        key: 'b' + b.number + '.' + layer, layer, control: label, output, missing: false,
      })) });
  }
  return result;
}

export function needsReview(sheet: Sheet, route: Route) {
  const entry = sheet.actions[route.key];
  return !!entry && (route.missing || route.control !== entry.control || route.output !== entry.output);
}

/** Typing a note must not silently accept a changed assignment. */
export function editBinding(sheet: Sheet, route: Route, action: string, accept = false): Sheet {
  const actions = { ...sheet.actions };
  if (!action.trim()) delete actions[route.key];
  else {
    const old = actions[route.key];
    if (route.missing && (!old || accept)) throw new Error('This profile does not have that axis.');
    actions[route.key] = old && !accept ? { ...old, action } : { control: route.control, output: route.output, action };
  }
  return { ...sheet, actions };
}

/** A shift with the unchanged contact output uses the normal note unless the pilot supplied a specific one. */
export function layerAction(sheet: Sheet, row: BindingRow, layer: number) {
  const route = row.routes[layer] ?? row.routes[0];
  const normal = row.routes[0];
  const used = !sheet.actions[route.key] && normal.output === route.output ? normal : route;
  return { action: sheet.actions[used.key]?.action || '', review: needsReview(sheet, used) };
}

export type SheetFilter = 'active' | 'actions' | 'review' | 'all';

export function filterRows(rows: BindingRow[], sheet: Sheet, mode: SheetFilter, query: string) {
  const text = query.toLocaleLowerCase().trim();
  return rows.filter(row => {
    const any = row.routes.some(r => !!sheet.actions[r.key]);
    if (!any && (row.routes[0].missing || mode === 'active' && !row.active || mode === 'actions')) return false;
    if (mode === 'review' && !row.routes.some(r => needsReview(sheet, r))) return false;
    return !text || [row.kind + ' ' + row.number, row.control, row.source, ...row.routes.flatMap(r => {
      const old = sheet.actions[r.key];
      return [r.output, old?.action || '', old?.control || '', old?.output || ''];
    })].some(s => s.toLocaleLowerCase().includes(text));
  });
}

function checkedText(value: unknown, field: string, limit: number, multiline = false) {
  if (typeof value !== 'string' || value.length > limit || (!multiline && (!value.trim() || /[\r\n]/.test(value))) ||
    /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(value))
    throw new Error('Invalid ' + field + '. Use up to ' + limit + ' visible characters.');
  return value.trim();
}

export const actionLabel = (value: string) => checkedText(value, 'game action', ACTION_LIMIT);

const extendedAxis = /^a(?:1[7-9]|2\d|3[0-2])$/;

function checkedSheet(data: Partial<Sheet> | null | undefined, extended: boolean) {
  const title = checkedText(data?.title, 'sheet title', TITLE_LIMIT);
  const notes = checkedText(data?.notes, 'notes', NOTE_LIMIT, true);
  const list = data?.actions;
  if (!list || typeof list !== 'object' || Array.isArray(list)) throw new Error('Missing game bindings.');
  const actions: Record<string, Binding> = {};
  for (const [key, value] of Object.entries(list)) {
    const classic = /^(?:a(?:[1-9]|1[0-6])|b(?:[1-9]|[1-9]\d|1[01]\d|12[0-8])\.[012])$/.test(key);
    if (key.length > 6 || key.trim() !== key || !(classic || extended && extendedAxis.test(key)))
      throw new Error('Invalid button, layer or axis in the binding sheet.');
    actions[key] = {
      control: checkedText(value?.control, 'control', 256),
      output: checkedText(value?.output, 'output', 256),
      action: actionLabel(value?.action),
    };
  }
  return { title, notes, actions };
}

export function bindingFile(sheet: Sheet) {
  const data = checkedSheet(sheet, true);
  const version = Object.keys(data.actions).some(key => extendedAxis.test(key)) ? 2 : 1;
  return new TextEncoder().encode(JSON.stringify({ format: 'vkb-unleashed-bindings', version, ...data }, null, 2));
}

export function readBindingFile(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > SHEET_LIMIT) throw new Error('Choose a binding sheet up to 1 MiB.');
  let value;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new Error('Invalid JSON. Choose an exported binding sheet.'); }
  if (value?.format !== 'vkb-unleashed-bindings' || ![1, 2].includes(value.version)) throw new Error('Unrecognized binding sheet or version.');
  return checkedSheet(value, value.version === 2);
}

export function bindingCsv(sheet: Sheet, rows: BindingRow[], shifts: boolean) {
  const table: (string | number)[][] = [['Sheet', 'Type', 'Number', 'Control', 'Source', 'Layer', 'Output', 'Game action', 'Review', 'Previous control', 'Previous output']];
  for (const row of rows) for (const route of row.routes) {
    if (route.layer && !shifts) continue;
    const entry = sheet.actions[route.key];
    const changed = needsReview(sheet, route);
    table.push([sheet.title, row.kind, row.number, row.control, row.source, LAYERS[route.layer], route.output,
      entry?.action ?? '', changed ? 'Check' : '', changed ? entry.control : '', changed ? entry.output : '']);
  }
  return '\ufeff' + table.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
