import { outputSettings, partner } from './axes';
import { axisCount, blockCrcOk, firmwareWord, hatCount, modelRefusal, NG_PAIR, transferRefusal, typeId, withFixedCrc } from './block';
import { curveMode, curveSwitches, curveUsers, setGains } from './curve';
import { hasHatMouseSource, povBase, povFormat, povOutput, povType, pulseSettings } from './device';
import { fieldText, type FieldDifference } from './fieldDifferences';
import { axisInfo } from './input';
import { moduleAxisCount, moduleBase } from './modules';
import { extendedKeys, fieldsForOutput, outputAt, outputFieldsAt, outputName, outputNameAt, outputOf, setOutputAt, shortcutAt } from './outputs';
import { owners, physicalOf, physicalSettings } from './physical';
import { CURVE_COUNT, CURVE_POINTS, curveBase, EXT_TYPES, extDevice, logicalAxisBase, logicalEntry, physicalAxisBase, sensorType } from './schema';
import { validateValue, type Setting } from './settings';

export const rebuildGroups = {
  axes: 'Axis direction and deadzones', fixed: 'FA3 fixed positions', curves: 'Response curves', filters: 'Sensor filters', outputs: 'Joystick outputs',
  shift: 'Shift destinations', timing: 'Pulse and tempo timing', keys: 'Keyboard shortcuts',
} as const;
export type RebuildGroup = keyof typeof rebuildGroups;
export interface RebuildChange extends FieldDifference { group: RebuildGroup }
type Edit = (draft: Uint8Array) => void;

export function rebuildRefusal(current: Uint8Array, source: Uint8Array) {
  const mismatch = modelRefusal(current, source);
  if (mismatch) return mismatch;
  if (!blockCrcOk(source)) return 'The source profile checksum is invalid.';
  const fw = firmwareWord(current), previous = firmwareWord(source);
  if (fw === previous) return 'Firmware matches. Use the regular profile import.';
  if (!typeId(current) || typeId(current) === 255 || fw < 0x1000 || fw >= 0x3000 || fw >> 12 !== previous >> 12)
    return 'Rebuilding requires a known controller type and the same major firmware version.';
  for (let i = 0; i < 8; i++) {
    const here = extDevice(current, i), there = extDevice(source, i);
    if (!here.type && !there.type) continue;
    const at = moduleBase(i), count = moduleAxisCount(i).read(current);
    // Ignore polling, address and LED assignments. Require the same grip and input routing.
    if (!EXT_TYPES[here.type] || here.type !== there.type || here.port !== there.port ||
      current[at + 4] !== source[at + 4] || ((current[at + 5] ^ source[at + 5]) & 0x3f) ||
      ((current[at + 7] ^ source[at + 7]) & 4) || (current[at + 3] & 3) !== (source[at + 3] & 3) ||
      count > 8 || count !== moduleAxisCount(i).read(source) ||
      current.subarray(at + 8, at + 8 + count).some((v, j) => v !== source[at + 8 + j]))
      return 'Module ' + (i + 1) + ' differs in type or input layout (' + here.name + ' / ' + there.name + ').';
  }
  return null;
}

function sameSensor(a: Uint8Array, b: Uint8Array, n: number) {
  if (n >= axisCount(a)) return false;
  const at = physicalAxisBase(n);
  return sensorType(a, n) < 7 && sensorType(a, n) === sensorType(b, n) && !((a[at + 1] ^ b[at + 1]) & 16);
}

export function sameAxis(a: Uint8Array, b: Uint8Array, n: number) {
  if (n >= axisCount(a)) return false;
  const at = logicalAxisBase(n), info = axisInfo(a, n);
  // Keep the same enabled source, centre, usage, relative mode, direction of
  // the source and combining rules. Only the output inversion bit is portable.
  return info.enabled && !((a[at] ^ b[at]) & ~64) && a[at + 1] === b[at + 1] &&
    !((a[at + 2] ^ b[at + 2]) & 16) && a[at + 5] === b[at + 5] &&
    !((a[at + 6] ^ b[at + 6]) & 128) && sameSensor(a, b, info.sensor) && partner(a, n) === partner(b, n);
}

export function isJoystickLine(b: Uint8Array, i: number) {
  const kind = outputOf(b, i);
  return kind === 'auto' || kind === 'button' || kind === 'hat' || kind === 'none';
}

function outputEdit(current: Uint8Array, source: Uint8Array, i: number, target: number): string | Edit {
  const at = logicalEntry(i), kind = outputOf(source, i);
  const ng = current.length === NG_PAIR;
  if (!isJoystickLine(current, i) && outputAt(current, target) !== 'key') return 'The current line has a special function.';
  if (kind === 'key') {
    if ((current[0xb] & 12) !== 12) return 'Enable logical mapping and a virtual keyboard first.';
    const usage = source[at] + 1, modifiers = (source[at + 1] + 1) & 255;
    if (usage === 102) return 'A power key needs manual configuration.';
    return b => shortcutAt(b, target, usage, modifiers, extendedKeys(b));
  }
  if (kind !== 'auto' && kind !== 'none' && kind !== 'button' && kind !== 'hat')
    return 'Only joystick outputs and keyboard shortcuts can be rebuilt.';
  const values = fieldsForOutput(source, i).map(field => field.read(source));
  if (kind === 'button' && (values[0] > current[0x1d] || values[1] > current[0x1d]))
    return 'The assigned button exceeds the current button count.';
  if (kind === 'hat') {
    const hat = values[0] - 1;
    if (hat >= hatCount(source) || hat >= hatCount(current) || hat >= (current[0x1e] & 7) || values[2] > 1 + (current[0x1e] >> 3 & 7))
      return 'The destination hat or virtual controller is unavailable.';
    const start = povBase(hat);
    const sourceFormat = povFormat(source), currentFormat = povFormat(current);
    const sourceType = sourceFormat.types[povType(source, hat)];
    const currentType = currentFormat.types[povType(current, hat)];
    const mode = povOutput(current, hat);
    const different = !sourceType || sourceType !== currentType || mode !== povOutput(source, hat) ||
      !sourceFormat.outputs[mode] || sourceFormat.outputs[mode] !== currentFormat.outputs[mode] ||
      ((mode === 4 || mode === 5) && hasHatMouseSource(source) !== hasHatMouseSource(current)) ||
      sourceFormat.layout !== currentFormat.layout || sourceFormat.firstOffset !== currentFormat.firstOffset ||
      sourceFormat.firstOffset === null ||
      (ng ? mode !== 0 : source.subarray(start, start + 4).some((v, j) => v !== current[start + j]));
    if (different) return 'Hat behavior differs between profiles.';
  }
  return b => {
    setOutputAt(b, target, kind);
    outputFieldsAt(b, target, b).forEach((field, j) => field.write(b, values[j]));
  };
}

export type RebuildPlan = {
  changes: RebuildChange[];
  skipped: string[];
  apply: (selected: ReadonlySet<number>) => Uint8Array;
};

/** The destination is a private snapshot. Only decoded operations can be selected. */
export function rebuildBuilder(base: Uint8Array, source: Uint8Array) {
  const changes: RebuildChange[] = [], edits: Edit[] = [], skipped: string[] = [];
  const offer = (group: RebuildGroup, label: string, from: string, to: string, edit: Edit) => {
    changes.push({ group, label, from, to });
    edits.push(edit);
  };
  function setting(group: RebuildGroup, prefix: string, field: Setting, old = field) {
    const from = field.read(base), to = old.read(source);
    if (from === to) return;
    const label = prefix + field.label;
    try { validateValue(field, to); }
    catch { skipped.push(label + ' · Value out of range.'); return; }
    offer(group, label, fieldText(field, from), fieldText(field, to), b => field.write(b, to));
  }
  function output(i: number, target = logicalEntry(i)) {
    const label = 'Line ' + (i + 1), at = logicalEntry(i);
    if (base[target] === source[at] && base[target + 1] === source[at + 1]) return;
    const edit = outputEdit(base, source, i, target);
    if (typeof edit === 'string') { skipped.push(label + ' · ' + edit); return; }
    // A canonical round trip catches invalid packed values and spare payload bytes.
    const check = base.slice();
    try { edit(check); }
    catch (err) {
      skipped.push(label + ' · ' + (err instanceof Error ? err.message : 'Unsupported output.'));
      return;
    }
    if (check[target] !== source[at] || check[target + 1] !== source[at + 1]) {
      skipped.push(label + ' · Output has unrecognized data.');
      return;
    }
    const keys = outputAt(base, target) === 'key' || outputOf(source, i) === 'key';
    offer(keys ? 'keys' : 'outputs', label, outputNameAt(base, target, 'Auto · ' + (i + 1)), outputName(source, i), edit);
  }
  function plan(finish: (b: Uint8Array) => Uint8Array): RebuildPlan {
    const apply = (selected: ReadonlySet<number>) => {
      const draft = base.slice();
      for (const id of selected) {
        if (!Number.isInteger(id) || !edits[id]) throw new RangeError('Unknown rebuild setting.');
        edits[id](draft);
      }
      return finish(draft);
    };
    return { changes, skipped, apply };
  }
  return { offer, setting, output, skipped, plan };
}

/** Build named operations against a snapshot of the destination. An old
 * profile is never relabelled or passed to the ordinary importer for loading. */
export function planRebuild(current: Uint8Array, source: Uint8Array) {
  const error = rebuildRefusal(current, source);
  if (error) throw new Error(error);
  const base = current.slice();
  const { setting, offer, skipped, output, plan } = rebuildBuilder(base, source);
  for (let n = 0; n < axisCount(base); n++) {
    const info = axisInfo(base, n), primary = partner(base, n), label = 'Axis ' + (n + 1) + ' · ' + info.name + ' · ';
    if (!info.enabled && !axisInfo(source, n).enabled) continue;
    if (!sameAxis(base, source, n) || (primary !== null &&
      (primary === n || !sameAxis(base, source, primary) || partner(base, primary) !== null))) {
      skipped.push(label + 'Axis routing, sensor or pairing differs.');
      continue;
    }
    const { main, deadzones } = outputSettings(base, n);
    for (const f of main) if (f.label === 'Inverted') setting('axes', label, f);
    for (const f of deadzones) if (f.label !== 'Circular deadzone') setting('axes', label, f);
  }
  const currentSwitches = curveSwitches(base), oldSwitches = curveSwitches(source);
  for (let n = 0; n < CURVE_COUNT; n++) {
    const at = curveBase(n), gains = (b: Uint8Array) => Array.from(b.subarray(at, at + CURVE_POINTS));
    const from = gains(base), to = gains(source);
    if (from.join() === to.join()) continue;
    const users = curveUsers(base, n), label = 'Curve ' + (n + 1);
    const switches = currentSwitches[n];
    if (JSON.stringify(switches) !== JSON.stringify(oldSwitches[n]) ||
      switches.some(s => s.sensor > axisCount(base) || !sameSensor(base, source, s.sensor - 1))) {
      skipped.push(label + ' · Button switches or the sensors they control differ.');
      continue;
    }
    if (!users.length || users.join() !== curveUsers(source, n).join() ||
      users.some(i => !sameSensor(base, source, i)) || curveMode(n).read(base) !== curveMode(n).read(source)) {
      skipped.push(label + ' · Requires the same active sensors and curve mode.');
      continue;
    }
    const triggers = [...new Set(switches.map(s => s.line))];
    const detail = triggers.length ? ' · Button lines ' + triggers.join(', ') : '';
    offer('curves', label + ' · Sensors ' + users.map(i => i + 1).join(', ') + detail, from.join(' '), to.join(' '),
      b => setGains(b, users[0], to));
  }

  const here = owners(base), there = owners(source);
  for (let i = 0; i < 128; i++) {
    const label = 'Line ' + (i + 1);
    if (here[i] === i && there[i] === i && physicalOf(base, i) === 'button' && physicalOf(source, i) === 'button') {
      for (const f of physicalSettings(base, i)) {
        const to = f.read(source);
        if (to && to !== f.read(base) && (!isJoystickLine(base, to - 1) || !isJoystickLine(source, to - 1))) {
          skipped.push(label + ' · ' + f.label + ' refers to a special output.');
          continue;
        }
        setting('shift', label + ' · ', f);
      }
    }
    output(i);
  }
  for (const f of pulseSettings.slice(0, 4)) setting('timing', '', f);
  return plan(draft => {
    const result = withFixedCrc(draft), reason = transferRefusal(base, result);
    if (reason) throw new Error(reason);
    return result;
  });
}
