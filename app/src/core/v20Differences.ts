import { NG_PAIR, NG_RECORD } from './block';
import { ngFixSettings, ngKeySettings, ngMouseSettings, ngPulseSettings, povSettings, trimFields, usbSettings } from './device';
import { fieldDifferences, type FieldDifference } from './fieldDifferences';
import { channelAt, channelFlags } from './lighting';
import { LOGIC_COUNT, logicBase, logicFields, logicType, OPERATIONS } from './logic';
import { moduleBase, moduleSettings, moduleSlot, registerMaskAt, serialAt, serialSettings } from './modules';
import { outputFieldsAt, outputNameAt } from './outputs';
import { chainSettings, matrixSettings, ngSystemAddress, spiSettings } from './ports';
import { choice, flag, type Setting } from './settings';
import { ngAdvanced, ngAxis, ngAxisFields, ngContact, ngCurve, ngLayer, ngOutput, ngVirtual, ngVirtualFields } from './v20';
import { ngButtonFields, ngFunction, ngLabel, type NgTable } from './v20Buttons';
import { encoderPair, encoderRoute, encoderSettings } from './v20Encoder';
import { generatorFields } from './v20Generator';
import { ngGripRecords } from './v20Grip';
import { ngLight, ngLightSettings, ngLights, type NgLightTable } from './v20Lighting';
import { routingFields, routingRecord, routingTables } from './v20Routing';
import { ngUnitAddress, ngUnitFields } from './v20Units';

export function ngRecordSettings(b: Uint8Array, table: NgTable, index: number) {
  const fn = ngFunction(b, table, index);
  if (table === 'contact') {
    if (fn === 'genF') return generatorFields(b, index);
    if (fn === 'encoder' && encoderPair(b, index) === 'encoder') return [...encoderSettings(b, index),
      ...[0, 1, 2].flatMap(slot => encoderRoute(b, index, slot).fields)];
  }
  return ngButtonFields(b, table, index);
}

/** Decode each side in its own mode, including any shared continuation bytes.
 * Never infer an edit solely from a different name or a file checksum. */
export function ngNamedChanges(before: Uint8Array, after: Uint8Array) {
  if (before.length !== NG_PAIR || after.length !== NG_PAIR) throw new Error('Expected two V20 pairs.');
  const rows: (FieldDifference & { area: string })[] = [];
  const changed = (at: number, size: number) => {
    for (let i = at; i < at + size; i++) if (before[i] !== after[i]) return true;
    return false;
  };
  function fields(area: string, left: Setting[], right = left) {
    for (const row of fieldDifferences(before, after, left, right)) rows.push({ area, ...row });
  }
  function compare(area: string, label: string, read: (b: Uint8Array) => string) {
    const from = read(before), to = read(after);
    if (from !== to) rows.push({ area, label, from, to });
  }

  if (changed(0xb, 0x35)) {
    fields('Controller · USB', usbSettings(before), usbSettings(after));
    fields('Controller · Keyboard', ngKeySettings);
    const timing = (b: Uint8Array) => [...ngPulseSettings, ...trimFields(b), ...ngFixSettings];
    fields('Controller · Timing and trim', timing(before), timing(after));
    fields('Controller · Mouse', ngMouseSettings);
    fields('Controller · Peripherals', spiSettings(before), spiSettings(after));
    fields('Controller · LED chain', chainSettings(true));
    fields('Controller · Matrix', matrixSettings);
    fields('Controller · Address', ngSystemAddress);
  }
  const mask = registerMaskAt(before);
  if (changed(mask, 2)) fields('Controller · Register mask',
    Array.from({ length: 16 }, (_, i) => flag('Register ' + (i + 1), mask, i)));
  for (let i = 0; i < 3; i++) if (changed(serialAt(i, before), 1)) fields('USART ' + (i + 1), serialSettings(i, before));
  for (let i = 0; i < 8; i++) if (changed(moduleBase(i, before), 24)) {
    const { connection, resources } = moduleSettings(i, before);
    fields('Module ' + (i + 1), [...connection, ...resources, ...Array.from({ length: 8 }, (_, j) => moduleSlot(i, j, before)).flat()]);
  }
  for (let i = 0; i < 24; i++) if (changed(ngUnitAddress(i), 6))
    fields('Controller · Unit ' + (i + 1), Object.values(ngUnitFields(i)));
  fields('Buttons', [ngAdvanced]);
  for (let i = 0; i < 32; i++) {
    if (changed(ngVirtual(i), 12)) fields('Input ' + (i + 1), ngVirtualFields(before, i), ngVirtualFields(after, i));
    if (changed(ngAxis(i), 4)) fields('Logical axis ' + (i + 1), ngAxisFields(i));
  }
  for (let i = 0; i < 8; i++) {
    if (changed(channelAt(before, i), 1)) fields('Shared lighting · Channels', channelFlags(before, i));
    const at = ngCurve(i);
    if (changed(at, 10)) compare('Curve ' + (i + 1), 'Gains at 10–100%', b => b.subarray(at, at + 10).join(' '));
    for (const table of routingTables) {
      const { at, size } = routingRecord(table, i);
      if (changed(at, size)) fields(table + ' ' + (i + 1), routingFields(before, table, i), routingFields(after, table, i));
    }
    if (i < 4 && changed(NG_RECORD + 0x270 + 6 * i, 6)) {
      const hat = (b: Uint8Array) => Object.values(povSettings(b, i)).flat();
      fields('Hat ' + (i + 1), hat(before), hat(after));
    }
  }
  for (let i = 0; i < LOGIC_COUNT; i++) {
    const at = logicBase(i, before);
    if (!changed(at, 8)) continue;
    const area = 'Boolean ' + (i + 1);
    const read = (b: Uint8Array) => {
      const op = logicType(b, i);
      return op && OPERATIONS[op] ? Object.values(logicFields(b, i)).flat() : [];
    };
    fields(area, [choice('Operation', at + 5, 6, 5, OPERATIONS)]);
    fields(area, read(before), read(after));
  }
  for (const table of Object.keys(ngLights) as NgLightTable[]) {
    const { at, count, label } = ngLights[table];
    for (let i = 0; i < count; i++) if (changed(at + i * 6, 6)) {
      const area = label + ' ' + (i + 1);
      const read = (b: Uint8Array) => Object.values(ngLightSettings(b, table, i)).flat();
      fields(area, read(before), read(after));
      compare(area, 'Color 1', b => ngLight(b, table, i).c1.join(' · '));
      compare(area, 'Color 2', b => ngLight(b, table, i).c2.join(' · '));
    }
  }
  for (const record of ngGripRecords) if (changed(record.at, record.size)) fields(record.name, record.fields);
  for (let i = 0; i < 128; i++) {
    const output = ngOutput(i);
    if (changed(output, 2)) {
      const area = 'Logical button ' + (i + 1);
      compare(area, 'Assignment', b => outputNameAt(b, output, 'Auto · ' + (i + 1)));
      fields(area, outputFieldsAt(before, output), outputFieldsAt(after, output));
    }
    const physical = changed(ngContact(i), 3), virtual = changed(ngLayer(i), 3);
    const encoder = !(i & 1) && changed(ngContact(i + 1), 3) &&
      [before, after].some(b => encoderPair(b, i) === 'encoder');
    const gen = virtual && [before, after].some(b => ngFunction(b, 'contact', i) === 'genF');
    const buttons = (area: string, table: NgTable) => {
      compare(area, 'Function', b => ngLabel(ngFunction(b, table, i)));
      fields(area, ngRecordSettings(before, table, i), ngRecordSettings(after, table, i));
    };
    if (physical || encoder || gen) buttons('Physical ' + (i + 1), 'contact');
    if (virtual) buttons('Virtual ' + (i + 1), 'layer');
  }
  return rows;
}
