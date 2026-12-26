import { assignments } from './assignments';
import { buttonRoutes, routeDescription } from './buttonRoutes';
import { partner } from './axes';
import { axisCount, CLASSIC_SIZE, firmwareText, NG_PAIR } from './block';
import { rowSends, type Sends } from './chart';
import { curveOn, curveSlot } from './curve';
import { axisInfo } from './input';
import { LOGIC_COUNT, logicBase, logicExtension, logicFields, logicTarget, logicType, OPERATIONS } from './logic';
import { physicalSettings } from './physical';
import { curveBase, curveNumberAt, inputType, logicalAxisBase, physicalAxisBase, physicalFunction } from './schema';
import type { Setting } from './settings';
import type { Control } from './wiring';

export type Scope = 'used' | 'edited' | 'all';

const route = (line: number, send: Sends) => send.via !== line ? send.text + ' (line ' + send.via + ')' : send.text;
export function describeSettings(b: Uint8Array, fields: Setting[]) {
  return fields.map(f => {
    const value = f.read(b);
    if (f.toggle) return value ? f.label : '';
    return f.label + ' ' + (f.choices?.[value] ?? value);
  }).filter(Boolean).join(' · ');
}

export const differs = (b: Uint8Array, stored: Uint8Array, at: number, size: number) =>
  b.subarray(at, at + size).some((v, i) => v !== stored[at + i]);

/** Describe the saved mapping itself. Advanced functions are rules, not predictions of live timing. */
export function deviceReport(name: string, b: Uint8Array, stored: Uint8Array, controls: Map<number, Control>) {
  const routes = buttonRoutes(b);
  const buttons = assignments(b, stored, controls).map(({ i, owner, wired, active, changed, job, output }) => {
    const number = i + 1, fn = physicalFunction(b, owner);
    const normal = route(number, rowSends(b, number));
    let details = owner !== i ? '' : fn.plain ? fn.detail : describeSettings(b, physicalSettings(b, owner)) || fn.detail;
    const map = routes.get(number);
    if (map && !fn.plain) details = [details, ...map.routes.map(r => r.label + ' → ' + routeDescription(b, r.line)),
      ...map.issues].filter(Boolean).join(' · ');
    const shifted = (n: 1 | 2) => {
      const value = route(number, rowSends(b, number, n));
      return value === normal ? '' : value;
    };
    return { number, control: wired?.name ?? '', source: wired?.owner ?? '', active, changed,
      physical: owner === i ? job : fn.kind + ' · pair ' + (owner + 1),
      logical: output, normal, shift1: shifted(1), shift2: shifted(2),
      details,
    };
  });
  const axes = Array.from({ length: axisCount(b) }, (_, i) => {
    const at = logicalAxisBase(i), info = axisInfo(b, i), source = info.sensor, sensor = physicalAxisBase(source);
    const valid = source < axisCount(b);
    const index = valid ? curveSlot(b, source) : null, linked = partner(b, i);
    const changed = differs(b, stored, at, 8) || differs(b, stored, sensor, 8) ||
      differs(b, stored, curveNumberAt(source), 1) || differs(b, stored, curveNumberAt(i) + 1, 1) ||
      index !== null && (differs(b, stored, curveBase(index), 10) || !!((b[0xd] ^ stored[0xd]) & (1 << index)));
    const mode = [!info.enabled && 'Disabled', !info.visible && 'Hidden', info.centred && 'Centred',
      b[at] & 64 && 'Inverted', b[at + 6] & 128 && 'Relative'].filter(Boolean).join(' · ');
    return {
      number: i + 1, active: info.enabled || changed, changed, usage: info.name, mode,
      sensor: !valid ? 'Unavailable' : (source + 1) + ' · ' + inputType(b, source), precision: (b[at + 2] & 15) + ' bit',
      deadzone: (linked !== null ? 'Linked to ' + (linked + 1) : b[at + 3] / 10 + '%') + ' / ' + b[at + 4] / 10 + '%',
      anti: b.length === CLASSIC_SIZE ? '' : b[curveNumberAt(i) + 1] / 10 + '%',
      curve: !valid ? 'Unavailable' : !curveOn(b, source) ? 'Off' : index === null ? 'Unassigned' : 'Curve ' + (index + 1),
    };
  });
  return { name, firmware: firmwareText(b), buttons, axes, logic: reportLogic(b, stored) };
}

export function reportLogic(b: Uint8Array, stored: Uint8Array) {
  return Array.from({ length: b.length === CLASSIC_SIZE ? 0 : LOGIC_COUNT }, (_, i) => {
    const op = logicType(b, i);
    const changed = differs(b, stored, logicBase(i, b), 8) ||
      b.length !== NG_PAIR && differs(b, stored, logicExtension(i), 4);
    const fields = op && op < OPERATIONS.length ? logicFields(b, i) : null;
    return { number: i + 1, active: !!op || changed, changed, operation: OPERATIONS[op] ?? 'Operation ' + op,
      input: fields ? describeSettings(b, fields.fields) : '', output: op ? logicTarget(b, i) : '',
      options: fields ? describeSettings(b, [...fields.output.filter(f => f.label !== 'Output layer' && f.label !== 'Output number'), ...fields.pulse, ...fields.group]) : '' };
  });
}

type StandardReport = ReturnType<typeof deviceReport>;
export type DeviceReport = Omit<StandardReport, 'buttons'> & {
  format?: 'V20';
  buttons: Array<StandardReport['buttons'][number] & { virtual?: string }>;
};

type ReportSection = 'buttons' | 'axes' | 'logic';
export const REPORT_SECTIONS: Record<ReportSection, string> = { buttons: 'Buttons', axes: 'Axes', logic: 'Boolean logic' };

export function filterReport(report: DeviceReport, scope: Scope, query: string, sections: ReportSection[]) {
  const term = query.trim().toLowerCase();
  const matches = (row: { number: number; changed: boolean; active: boolean }) =>
    (scope === 'all' || (scope === 'edited' ? row.changed : row.active)) &&
    (!term || Object.values(row).some(v => typeof v !== 'boolean' && String(v).toLowerCase().includes(term)));
  return { name: report.name, firmware: report.firmware, format: report.format,
    buttons: sections.includes('buttons') ? report.buttons.filter(matches) : [],
    axes: sections.includes('axes') ? report.axes.filter(matches) : [],
    logic: sections.includes('logic') ? report.logic.filter(matches) : [],
  };
}

// USB strings and profile names can begin with spreadsheet formula characters.
export function csvCell(value: string | number) {
  const clean = String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim();
  return '"' + (/^[=+\-@＝＋－＠]/.test(clean) ? "'" : '') + clean.replaceAll('"', '""') + '"';
}

export function reportCsv(report: DeviceReport) {
  const rows: (string | number)[][] = [[
    'Section', 'Number', 'Control', 'Source', 'Function', 'Logical output', 'Normal', 'SHIFT1', 'SHIFT2',
    'Precision', 'Low / high deadzone', 'Anti-deadzone', 'Curve', 'Details', 'Edited',
  ]];
  for (const r of report.buttons) rows.push(['Button', r.number, r.control, r.source, r.physical, r.logical,
    r.normal, r.shift1, r.shift2, '', '', '', '', r.details, r.changed ? 'Yes' : '']);
  for (const r of report.axes) rows.push(['Axis', r.number, r.usage, r.sensor, r.mode, '', '', '', '',
    r.precision, r.deadzone, r.anti, r.curve, '', r.changed ? 'Yes' : '']);
  for (const r of report.logic) rows.push(['Boolean', r.number, '', r.input, r.operation, r.output,
    '', '', '', '', '', '', '', r.options, r.changed ? 'Yes' : '']);
  if (report.format === 'V20') {
    // Retain the established column order for standard controllers.
    rows.forEach((r, i) => r.splice(5, 0, !i ? 'Virtual function' : report.buttons[i - 1]?.virtual ?? ''));
  }
  return '\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
