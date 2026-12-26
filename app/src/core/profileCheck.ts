import { axisCount, CLASSIC_SIZE, hatCount, isProfileSize, NG_PAIR } from './block';
import { outputSettings, sensorSettings, zoneInfo, zoneSettings } from './axes';
import { fixedAxes, idSettings, keySettings, mouseSettings, ngFixSettings, ngKeySettings, ngMouseSettings,
  ngPulseSettings, povSettings, pulseSettings, screenSettings, trimFields, usbSettings } from './device';
import type { DetentLayout } from './detents';
import { eventSettings, ledCount } from './lighting';
import { LOGIC_COUNT, logicFields, logicType, OPERATIONS } from './logic';
import { moduleSettings, moduleSlot, moduleSummary, serialSettings } from './modules';
import { fieldsForOutput, outputAddress, outputOf } from './outputs';
import { owners, physicalOf, physicalSettings } from './physical';
import { matrixSettings, ngSystemAddress, spiSettings, systemAddress } from './ports';
import { profileConflicts } from './review';
import { ledEvent, physicalEntry } from './schema';
import { supportedValue, type Setting } from './settings';
import { ngAxisFields, ngContact, ngLayer, ngVirtualFields } from './v20';
import { ngFunction } from './v20Buttons';
import { ngRecordSettings } from './v20Differences';
import { ngLight, ngLightLink, ngLights, ngLightSettings } from './v20Lighting';
import { ngProfileConflicts } from './v20Review';
import { ngUnitCount, ngUnitFields } from './v20Units';

export type CheckTarget = {
  section: 'contact' | 'layer' | 'output' | 'axis' | 'light' | 'logic' | 'device' | 'unit' | 'input' | 'zones';
  index: number;
  record?: number;
};
export type ProfileFinding = {
  kind: 'conflict' | 'stored';
  area: string;
  message: string;
  target?: CheckTarget;
};

function inspect(b: Uint8Array, layout?: DetentLayout) {
  const ng = b.length === NG_PAIR, classic = b.length === CLASSIC_SIZE;
  if (!ng && !isProfileSize(b.length)) throw new Error('Open a complete controller profile.');
  const conflicts = ng ? ngProfileConflicts(b) : new Set(profileConflicts(b, layout ?? 'unconfirmed'));
  const findings: ProfileFinding[] = Array.from(conflicts, message => ({ kind: 'conflict', area: 'Configuration', message }));
  const stored = (area: string, message: string, target?: CheckTarget) =>
    findings.push({ kind: 'stored', area, message, target });
  function fields(area: string, list: Setting[], target?: CheckTarget) {
    for (const field of list) {
      const value = field.read(b);
      if (!supportedValue(field, value))
        stored(area, field.label + ' · ' + value + (field.choices ? ' is outside the listed choices.' : ' is outside the editable range.'), target);
    }
  }
  const device = (index: number, record?: number): CheckTarget => ({ section: 'device', index, record });
  const modules = ng ? 5 : 4, ports = ng ? 4 : 5;
  fields('USB and keys', [...usbSettings(b), ...(ng ? ngKeySettings : [...idSettings, ...keySettings])], device(0));
  fields('Timing and trim', [...(ng ? ngPulseSettings : pulseSettings), ...trimFields(b), ...(ng ? ngFixSettings : fixedAxes(b))], device(1));
  fields('Mouse', ng ? ngMouseSettings : [...mouseSettings, ...screenSettings], device(3));
  fields('Ports', [...matrixSettings, ...spiSettings(b), ...(ng ? ngSystemAddress : systemAddress)], device(ports));
  for (let i = 0; i < 3; i++) fields('USART ' + (i + 1), serialSettings(i, b), device(ports));
  for (let i = 0; i < 8; i++) {
    const module = moduleSummary(b, i);
    if (!module.type) continue;
    const { connection, resources } = moduleSettings(i, b);
    const area = 'Module ' + (i + 1);
    fields(area, [...connection, ...resources], device(modules, i));
    for (let slot = 0; slot < Math.min(8, module.axes); slot++)
      fields(area + ' · Slot ' + (slot + 1), moduleSlot(i, slot, b), device(modules, i));
  }
  for (let i = 0; i < hatCount(b); i++) {
    const unreported = i >= (b[0x1e] & 7);
    fields('Hat ' + (i + 1) + (unreported ? ' · Beyond USB hat count' : ''), Object.values(povSettings(b, i)).flat(), device(2, i));
  }
  if (ng) {
    for (let i = 0; i < ngUnitCount; i++) {
      const unit = ngUnitFields(i);
      if (unit.type.read(b)) fields('Unit ' + (i + 1), Object.values(unit), { section: 'unit', index: i });
    }
    for (let i = 0; i < 32; i++) {
      fields('Axis ' + (i + 1), ngAxisFields(i), { section: 'axis', index: i });
      fields('Input ' + (i + 1), ngVirtualFields(b, i), { section: 'input', index: i });
    }
  } else {
    for (let i = 0; i < axisCount(b); i++) {
      fields('Axis ' + (i + 1), Object.values(outputSettings(b, i)).flat(), { section: 'axis', index: i });
      const { main, filter, calibration, trim } = sensorSettings(i);
      fields('Sensor ' + (i + 1), [...main, ...filter, ...calibration, ...(classic ? trim.slice(0, 2) : trim)], { section: 'input', index: i });
      if (i < 8 && zoneInfo(b, i).mode) fields('Axis to buttons ' + (i + 1), zoneSettings(b, i), { section: 'zones', index: i });
    }
  }
  const owner = ng ? undefined : owners(b);
  for (let i = 0; i < 128; i++) {
    const target: CheckTarget = { section: 'output', index: i };
    const area = 'Logical button ' + (i + 1);
    if (outputOf(b, i) === 'unknown') stored(area, 'Unrecognized output ' + b[outputAddress(b, i)] + '.', target);
    else fields(area, fieldsForOutput(b, i), target);
    if (ng) {
      for (const section of ['contact', 'layer'] as const) {
        const name = (section === 'contact' ? 'Physical ' : 'Virtual ') + (i + 1);
        const at = section === 'contact' ? ngContact(i) : ngLayer(i);
        if (ngFunction(b, section, i) === 'unknown')
          stored(name, 'Unrecognized assignment ' + b[at] + '.', { section, index: i });
        else fields(name, ngRecordSettings(b, section, i), { section, index: i });
      }
    } else if (owner?.[i] === i) {
      const name = 'Physical ' + (i + 1);
      if (physicalOf(b, i) === 'unknown')
        stored(name, 'Unrecognized assignment ' + b[physicalEntry(i)] + '.', { section: 'contact', index: i });
      else fields(name, physicalSettings(b, i), { section: 'contact', index: i });
    }
  }
  if (!classic) for (let i = 0; i < LOGIC_COUNT; i++) {
    const op = logicType(b, i);
    if (!op) continue; // Disabled records may retain old destinations and timing.
    const area = 'Boolean ' + (i + 1), target: CheckTarget = { section: 'logic', index: i };
    if (!OPERATIONS[op]) stored(area, 'Unrecognized operation ' + op + '.', target);
    else {
      const { fields: inputs, output, pulse, group } = logicFields(b, i);
      fields(area, [...inputs, ...output, ...group, ...(pulse[0]?.read(b) ? pulse : [])], target);
    }
  }
  const count = ng ? ngLights.controller.count + ngLights.profile.count : ledCount(b);
  for (let i = 0; i < count; i++) {
    const target: CheckTarget = { section: 'light', index: i };
    if (ng) {
      const { table, index, label } = ngLightLink(i);
      if (!ngLight(b, table, index).empty) fields(label, Object.values(ngLightSettings(b, table, index)).flat(), target);
    } else if (!ledEvent(b, i).empty) fields('Light rule ' + (i + 1), Object.values(eventSettings(b, i)).flat(), target);
  }
  return findings;
}

const key = (finding: ProfileFinding) => JSON.stringify([finding.kind, finding.area, finding.message]);

/** Read only. Keep existing findings separate from warnings about attempting a write. */
export function checkProfile(selected: Uint8Array, original = selected, layout?: DetentLayout) {
  if (selected.length !== original.length) throw new Error('Compare profiles of the same format.');
  const findings = inspect(selected, layout);
  const before = original === selected ? undefined : new Set(inspect(original, layout).map(key));
  return findings.map(finding => ({ ...finding, added: !!before && !before.has(key(finding)) }));
}
