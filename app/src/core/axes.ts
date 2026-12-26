import { axisCount, CLASSIC_SIZE } from './block';
import { axisInfo } from './input';
import { curveOn, curveSlot } from './curve';
import { AXIS_SLOTS, curveNumberAt, getBits, INPUT_TYPES, LOGICAL_AXIS, logicalAxisBase, PHYSICAL_AXIS, physicalAxisBase,
  sensorType, setBits, type FieldDef } from './schema';
import { boundedIndex, choice, computed, flag, setting, verified, type Setting } from './settings';

export const combineModes = ['Off', 'Difference 1', 'Difference 2', 'Combine 1', 'Combine 2',
  'BrakeV', 'BrakeV 2', 'BrakeV 3', 'BrakeV 1', 'Average'];
export const slots = Array.from({ length: AXIS_SLOTS }, (_, i) => i);

function fields(defs: FieldDef[], at: number) {
  return (...keys: string[]) => keys.map(key => {
    const def = defs.find(f => f.key === key)!;
    const { byte, bit, width, label } = def;
    return setting(label, at + byte, bit, width, {
      conf: def.conf, offset: def.offset, scale: def.kind === 'tenths' ? 0.1 : 1,
      toggle: def.kind === 'bool', choices: def.options, hint: def.hint,
      ...(def.min !== undefined && { min: def.min }), ...(def.max !== undefined && { max: def.max }),
    });
  });
}

export function partner(b: Uint8Array, n: number) {
  const at = logicalAxisBase(n);
  return b[at + 1] & 64 ? b[at + 3] & 15 : null;
}

/** A secondary slot uses its low deadzone byte as an index. Never edit that byte as a percentage. */
export function setPartner(b: Uint8Array, slot: number, primary: number | null) {
  boundedIndex(slot, axisCount(b));
  const at = logicalAxisBase(slot), current = partner(b, slot);
  if (primary === null) {
    if (current === null) return;
    b[at + 1] &= ~64;
    b[at + 3] = current === slot || current >= axisCount(b) || partner(b, current) !== null ? 0 : b[logicalAxisBase(current) + 3];
    return;
  }
  boundedIndex(primary, axisCount(b));
  if (slot === primary || partner(b, primary) !== null || slots.slice(0, axisCount(b)).some(i => partner(b, i) === slot))
    throw new Error('Choose an independent primary axis. Circular deadzones cannot form a chain.');
  b[at + 1] |= 64;
  b[at + 3] = primary;
}

export function outputSettings(b: Uint8Array, n: number) {
  const at = logicalAxisBase(n);
  const pick = fields(LOGICAL_AXIS, at), linked = partner(b, n);
  const options: Record<number, string> = { 0: 'Off' };
  if (!slots.slice(0, axisCount(b)).some(i => partner(b, i) === n)) {
    for (const i of slots.slice(0, axisCount(b))) if (i !== n && partner(b, i) === null)
      options[i + 1] = (i + 1) + ' · ' + axisInfo(b, i).name;
  }
  const primary = computed('Circular deadzone', d => (partner(d, n) ?? -1) + 1, (d, v) => setPartner(d, n, v ? v - 1 : null),
    { choices: options, hint: 'Share the centre deadzone of another output' });
  const deadzones = [
    ...(linked === null ? pick('dzlo') : []), ...pick('dzhi'),
    ...(b.length === CLASSIC_SIZE ? [] : [setting('Anti-deadzone (%)', curveNumberAt(n) + 1, 0, 8, { scale: 0.1, ...verified })]), primary,
  ];
  return {
    main: [...pick('en', 'vis'), setting('Physical axis', at, 0, 4, { offset: 1, max: axisCount(b), ...verified }), ...pick('usage', 'prec', 'ctr', 'inv'), flag('Reverse source data', at + 2, 4)],
    deadzones,
    motion: [...pick('rel'), choice('Relative multiplier', at + 2, 5, 2, ['×1', '×2', '×4', '×8']),
      choice('Relative response', at + 2, 7, 1, ['Linear', 'Square']), flag('Force limit', at + 1, 4),
      setting('FA3 fixed value (%)', at + 7, 0, 8, { max: 100 })],
    combine: [choice('Combine mode', at + 5, 3, 4, combineModes),
      setting('Forcing axis', at + 5, 0, 3, { offset: 1 }), choice('Direction', at + 5, 7, 1, ['Subtract', 'Add']),
      setting('Maximum effect (%)', at + 6, 0, 7, { max: 100 })],
  };
}

export function sensorSettings(n: number) {
  const at = physicalAxisBase(n), sources = 0x790 + n * 4;
  const pick = fields(PHYSICAL_AXIS, at);
  const source = computed('Input type', d => sensorType(d, n), (d, value) => {
    setBits(d, at, 3, 1, value & 1);
    setBits(d, at + 3, 3, 1, value >> 1 & 1);
    setBits(d, at + 3, 7, 1, value >> 2);
  }, { choices: INPUT_TYPES.slice(0, 7) });
  return {
    main: [source, flag('External sensor', at + 1, 4), ...pick('inv', 'mpl', 'acn', 'acl')],
    filter: pick('filter', 'thr', 'hf'),
    trim: [choice('Trimmer mode', at, 7, 1, ['Standard', 'Modified']),
      choice('Trimmer', at + 3, 5, 2, ['Off', 'Positive', 'Negative', 'Input']),
      choice('Trim source', sources, 4, 2, ['AUX', 'Physical normalized', 'Logical']),
      setting('Trim source axis', sources, 0, 4, { offset: 1 }),
      setting('Virtual input axis', sources, 6, 4, { offset: 1 })],
    calibration: [setting('Base quadrant', at + 3, 0, 2), flag('Reverse MaRS rotation', at + 3, 2),
      setting('Upper gain · KdHi', at + 4, 0, 8, { min: 1 }),
      setting('Lower gain · KdLo', at + 5, 0, 8, { min: 1 }),
      setting('Zero offset · Bias', at + 6, 0, 13, { signed: true })],
  };
}

export const zoneBase = (n: number) => 0x30c + 2 * boundedIndex(n, 8);
export const zoneNames = ['Off', 'Edges 1', 'Edges 2', 'Zones', 'Upper limit', 'Lower limit', 'Both limits'];
export const zoneInfo = (b: Uint8Array, n: number) => zoneInfoAt(b, zoneBase(n));
export function zoneInfoAt(b: Uint8Array, at: number) {
  const type = b[at] & 3, count = b[at] >> 2 & 15, first = (b[at + 1] >> 1) + 1;
  const mode = !type || count > 1 ? type : count === 0 ? 5 : type === 2 ? 6 : 4;
  const length = !type ? 0 : count >= 2 ? count : type === 2 ? 2 : 1;
  return { mode, count, first, length, end: first + length - 1, hysteresis: [0, 1, 3, 5][b[at] >> 6] };
}

export const zoneSettings = (b: Uint8Array, n: number) => zoneFieldsAt(b, zoneBase(n), 2);
export function zoneFieldsAt(b: Uint8Array, at: number, hysteresisBits: 2 | 3) {
  const mode = computed('Conversion', d => zoneInfoAt(d, at).mode, (d, v) => {
    if (v === 0) setBits(d, at, 0, 2, 0);
    else if (v >= 4) setBits(d, at, 0, 6, [7, 3, 6][v - 4]);
    else setBits(d, at, 0, 6, Math.max(2, zoneInfoAt(d, at).count) * 4 + v);
  }, { choices: zoneNames });
  const fields: Setting[] = [mode];
  if (zoneInfoAt(b, at).mode < 4) fields.push(setting('Zones', at, 2, 4, { ...verified, min: 2 }));
  fields.push(setting('First virtual button', at + 1, 1, 7, { offset: 1, ...verified }),
    choice('Hysteresis (%)', at, 6, hysteresisBits, ['0', '1', '3', '5']));
  return fields;
}

export function axisWarnings(b: Uint8Array) {
  const problems: string[] = [];
  const taken = new Map<number, number>();
  for (const i of slots.slice(0, axisCount(b))) {
    const at = logicalAxisBase(i), axis = axisInfo(b, i), p = partner(b, i);
    if (axis.enabled && axis.sensor >= axisCount(b)) problems.push('Axis ' + (i + 1) + ' references an unavailable sensor.');
    if (p !== null && (p >= axisCount(b) || partner(b, p) !== null || !axisInfo(b, p).enabled))
      problems.push('Axis ' + (i + 1) + ' shares a deadzone with a disabled or dependent axis.');
    if (axis.enabled && (b[at + 2] & 15) < 8) problems.push('Axis ' + (i + 1) + ' has less than 8-bit precision.');
    if (axis.enabled && getBits(b, at + 5, 3, 4) && (b[at + 5] & 7) === i)
      problems.push('Axis ' + (i + 1) + ' uses itself as a forcing axis.');
    if (curveOn(b, i) && curveSlot(b, i) === null)
      problems.push('Sensor ' + (i + 1) + ' has a response curve enabled without a curve assignment from 1 to 8.');
    if (i >= 8) continue;
    const z = zoneInfo(b, i);
    if (z.end > 128) problems.push('Axis ' + (i + 1) + ' uses virtual buttons beyond 128.');
    for (let line = z.first; line <= z.end; line++) {
      const used = taken.get(line);
      if (used !== undefined) {
        problems.push('Axes ' + (used + 1) + ' and ' + (i + 1) + ' overlap at virtual button ' + line + '.');
        break;
      }
      taken.set(line, i);
    }
  }
  return problems;
}
