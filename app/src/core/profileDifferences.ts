import { outputSettings, sensorSettings, zoneBase, zoneSettings } from './axes';
import { axisCount, BLOCK_SIZE, CLASSIC_SIZE, hasButtonExtension, hatCount, isProfileSize } from './block';
import { curveChoice, curveMode } from './curve';
import { tecsName } from './detentBank';
import { detentAddresses, detentControls, ENABLED, extended, NEW_DETENTS, tecsControls, totalSets, type DetentLayout } from './detents';
import { fixedAxes, idSettings, keySettings, mouseSettings, pointFields, povBase, povSettings,
  pulseSettings, SCREEN_POINTS, screenSettings, trimFields, usbSettings } from './device';
import { encoderMultipliers, multiplierBase } from './encoder';
import { fieldDifferences, type FieldDifference } from './fieldDifferences';
import { gripControls } from './grip';
import { channelMask, eventAt, eventSettings, gaugeAt, gaugeSettings, ledCount, lightingSettings, rgbValue } from './lighting';
import { LOGIC_COUNT, logicBase, logicExtension, logicFields, logicType, OPERATIONS } from './logic';
import { moduleBase, moduleSettings, moduleSlot, serialSettings } from './modules';
import { matrixSettings, spiSettings, systemAddress } from './ports';
import { curveBase, curveNumberAt, LED_EVENT_SIZE, logicalAxisBase, physicalAxisBase } from './schema';
import { choice, flag, setting, type Setting } from './settings';

export type ProfileDifference = FieldDifference & { area: string };

/** Named changes supplement the complete byte comparison. Limit decoding to
 * changed regions, particularly for interactive section and range previews. */
export function profileDifferences(before: Uint8Array, after: Uint8Array, family?: DetentLayout) {
  const rows: ProfileDifference[] = [];
  if (before.length !== after.length || !isProfileSize(before.length)) return rows;
  const classic = before.length === CLASSIC_SIZE;
  const changed = (start: number, length = 1) => {
    for (let i = start; i < start + length; i++) if (before[i] !== after[i]) return true;
    return false;
  };
  const fields = (area: string, left: Setting[], right = left) => {
    for (const row of fieldDifferences(before, after, left, right)) rows.push({ area, ...row });
  };
  const compare = (area: string, label: string, value: (b: Uint8Array) => string) => {
    const from = value(before), to = value(after);
    if (from !== to) rows.push({ area, label, from, to });
  };
  if (changed(10, 0x2a) || changed(0x327) || changed(0x5e0)) {
    fields('USB', usbSettings(before), usbSettings(after));
    fields('USB', [...idSettings, ...keySettings]);
    const timing = (b: Uint8Array) => [...pulseSettings, ...trimFields(b), ...fixedAxes(b)];
    fields('Timing and trim', timing(before), timing(after));
    fields('Mouse', [...mouseSettings, ...screenSettings]);
    fields('Button matrix', matrixSettings);
    fields('Serial peripherals', spiSettings(before), spiSettings(after));
    for (let n = 0; n < 3; n++) fields('USART ' + (n + 1), serialSettings(n));
    if (!classic) fields('Lighting', lightingSettings);
  }
  if (hasButtonExtension(before) && hasButtonExtension(after) && changed(multiplierBase, 16))
    fields('Encoder table', encoderMultipliers);
  if (changed(0x20, 2)) fields('Register mask', Array.from({ length: 16 }, (_, i) => flag('Register ' + (i + 1), 0x20, i)));
  if (changed(0x32c, 2)) fields('Controller', systemAddress);
  if (changed(0x2d, 3) || (!classic && changed(0x608, 18)))
    for (let i = 0; i < (classic ? 1 : SCREEN_POINTS); i++) fields('Mouse', pointFields(i));
  for (let i = 0; i < hatCount(before); i++) if (changed(povBase(i), 4)) {
    const read = (b: Uint8Array) => Object.values(povSettings(b, i)).flat();
    fields('Hat ' + (i + 1), read(before), read(after));
  }
  for (let i = 0; i < axisCount(before); i++) {
    const at = physicalAxisBase(i), curve = curveNumberAt(i);
    if (changed(logicalAxisBase(i), 8) || changed(curve + 1)) {
      const read = (b: Uint8Array) => Object.values(outputSettings(b, i)).flat();
      fields('Axis ' + (i + 1), read(before), read(after));
    }
    if (changed(at, 8) || changed(curve) || changed(0x790 + i * 4, 4)) {
      const { main, filter, calibration, trim } = sensorSettings(i);
      fields('Sensor ' + (i + 1), [...main, ...filter, ...calibration, flag('Response curve', at + 3, 4),
        ...(classic ? trim.slice(0, 2) : [...trim, curveChoice(i)])]);
    }
  }
  for (let i = 0; i < 8; i++) {
    if (changed(curveBase(i), 10) || changed(0xd)) {
      const area = 'Curve ' + (i + 1);
      fields(area, [curveMode(i)]);
      compare(area, 'Gains at 10–100%', b => b.subarray(curveBase(i), curveBase(i) + 10).join(' '));
    }
    if (changed(zoneBase(i), 2)) fields('Axis to buttons ' + (i + 1), zoneSettings(before, i), zoneSettings(after, i));
    if (changed(moduleBase(i), 16)) {
      const { connection, resources } = moduleSettings(i);
      fields('Module ' + (i + 1), [...connection, ...resources, ...Array.from({ length: 8 }, (_, n) => moduleSlot(i, n)).flat()]);
    }
    if (!classic && changed(0x3b0 + i)) for (const side of [0, 1] as const)
      compare('LED ' + i, 'Color ' + (side + 1) + ' channels', b => ['R', 'G', 'B'].filter((_, bit) => channelMask(b, i, side) & (1 << bit)).join('') || 'Off');
  }
  for (const input of ['trigger', 'brake'] as const) {
    const grip = gripControls(before, input);
    if (grip.supported && changed(grip.start, grip.size))
      fields(input === 'trigger' ? 'Folding trigger' : 'Brake lever', [grip.enable, ...grip.fields, ...grip.thresholds, ...grip.axis]);
  }
  if (classic) return rows;
  for (let i = 0; i < LOGIC_COUNT; i++) if (changed(logicBase(i), 8) || changed(logicExtension(i), 4)) {
    const read = (b: Uint8Array) => {
      const op = logicType(b, i);
      return op && op < OPERATIONS.length ? Object.values(logicFields(b, i)).flat() : [];
    };
    const area = 'Boolean ' + (i + 1);
    fields(area, [choice('Operation', logicBase(i) + 5, 6, 5, OPERATIONS)]);
    fields(area, read(before), read(after));
  }
  for (let i = 0; i < Math.min(ledCount(before), ledCount(after)); i++) if (changed(eventAt(i), LED_EVENT_SIZE)) {
    const area = 'LED event ' + (i + 1);
    const read = (b: Uint8Array) => Object.values(eventSettings(b, i)).flat();
    fields(area, read(before), read(after));
    for (const side of [0, 1]) compare(area, 'Color ' + (side + 1) + ' RGB', b => rgbValue(b, eventAt(i), 9 * side).join(' / '));
  }
  for (let i = 0; i < 4; i++) if (changed(gaugeAt(i), 12)) {
    const area = 'Indicator ' + (i + 1);
    fields(area, gaugeSettings(i));
    ['Downward', 'Center', 'Upward', 'Over limit'].forEach((name, j) =>
      compare(area, name + ' RGB', b => rgbValue(b, gaugeAt(i), 5 + 9 * j).join(' / ')));
  }
  if (family !== 'unconfirmed' && before.length === BLOCK_SIZE &&
      (changed(0xb00, 0x2b2) || family === 'tecsXT' && changed(0x740, 0x50))) {
    fields('Detents', [ENABLED, NEW_DETENTS, setting('Active set', 0xb0b, 0, 4, { offset: 1 })]);
    if (family === 'tecs') fields('TECS', tecsControls);
    // The same type number can mean different stops on different throttles.
    // Always leave the underlying byte rows available for an ambiguous layout.
    if (family && extended(before, family) === extended(after, family)) {
      for (let set = 0; set < totalSets(before, family); set++) {
        let old: number[], current: number[];
        try { old = detentAddresses(before, set, family); current = detentAddresses(after, set, family); }
        catch { break; }
        const name = 'Set ' + (set + 1);
        if (family === 'tecsXT') compare(name, 'Set name', b => tecsName(b, set));
        if (old.length !== current.length)
          rows.push({ area: name, label: 'Detent count', from: String(old.length), to: String(current.length) });
        current.forEach((at, i) => {
          if (old[i] === undefined || (old[i] === at && !changed(at, family === 'tecsXT' ? 8 : 6))) return;
          fields(name + ' · Detent ' + (i + 1), Object.values(detentControls(before, old[i], family)),
            Object.values(detentControls(after, at, family)));
        });
      }
    }
  }
  return rows;
}
