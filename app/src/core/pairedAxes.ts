import { partner as linkedTo, slots } from './axes';
import { axisCount, CLASSIC_SIZE, withFixedCrc } from './block';
import { curveMode, curveSlot, curveState, curveSwitches, fallingIntervals, storeGains } from './curve';
import type { Hand } from './gladiatorPair';
import { copyRestriction, partner, type GripDrafts } from './pairedContacts';
import { quickAxes } from './quickSetup';
import { sameAxis } from './rebuild';
import { curveNumberAt, inputType, logicalAxisBase, physicalAxisBase } from './schema';
import { setting, supportedValue, verified, type Setting } from './settings';

type Axis = ReturnType<typeof quickAxes>[number];
type Column = { output: string; source: string; inverted: string; low: string; high: string; anti: string; curve: string; gains: string };
export type AxisPair = { index: number; left?: Column; right?: Column; differs: boolean };
type Field = 'inverted' | 'low' | 'high' | 'anti' | 'gains';
export type AxisChange = { id: string; index: number; key: Field; label: string; before: string; after: string };
type Edit = (b: Uint8Array) => void;

function describe(b: Uint8Array, axis: Axis): Column {
  const { n, info, link, high, low, invert } = axis;
  const at = logicalAxisBase(n), sensor = info.sensor;
  const valid = sensor < axisCount(b);
  const state = valid ? curveState(b, sensor) : undefined;
  const slot = state?.index;
  return {
    output: [info.name, info.visible ? '' : 'Hidden', info.centred ? 'Centred' : 'One-way',
      (b[at + 2] & 15) + ' bit', b[at + 2] & 16 ? 'Reversed source' : '',
      b[at + 6] & 128 ? 'Relative' : '', (b[at + 5] >> 3) & 15 ? 'Combined' : ''].filter(Boolean).join(' · '),
    source: valid ? (sensor + 1) + ' · ' + inputType(b, sensor) + (b[physicalAxisBase(sensor)] & 4 ? ' · Inverted' : '') : 'Unavailable',
    inverted: invert.read(b) ? 'Inverted' : 'Normal',
    low: low ? low.read(b) + '%' : 'Linked to ' + (link! + 1),
    high: high.read(b) + '%',
    anti: b.length === CLASSIC_SIZE ? '—' : b[curveNumberAt(n) + 1] / 10 + '%',
    curve: !state ? 'Unavailable' : !state.on ? 'Off' : slot == null ? 'Unassigned' :
      (slot + 1) + (curveMode(slot).read(b) ? ' · 99%' : ''),
    gains: state?.on && state.points.length ? state.points.join(' ') : '—',
  };
}

function curveLimit(b: Uint8Array, axes: Axis[], switches: ReturnType<typeof curveSwitches>, sensor: number) {
  const slot = curveSlot(b, sensor);
  if (slot == null || !curveState(b, sensor).on) return 'Both sensors need an active curve.';
  if (axes.filter(a => a.info.sensor === sensor).length !== 1) return 'Several outputs use this sensor.';
  if (switches[slot].length || switches.some(group => group.some(item => item.sensor === sensor + 1)))
    return 'A button can change this curve or sensor.';
  for (let i = 0; i < axisCount(b); i++) {
    if (i !== sensor && curveSlot(b, i) === slot) return 'Another sensor can use this curve.';
  }
  return '';
}

/** Match by output number. Inversion changes only the logical direction. Calibration
 * and physical inversion are never copied, even between otherwise identical grips. */
export function compareAxes(drafts: GripDrafts, target: Hand) {
  const from = drafts[partner(target)].block, to = drafts[target].block;
  const before = new Uint8Array(to);
  const destination = quickAxes(to), source = quickAxes(from);
  const beforeSwitches = curveSwitches(to), afterSwitches = curveSwitches(from);
  const rows: AxisPair[] = [], changes: AxisChange[] = [], edits = new Map<string, Edit>();
  const skipped = new Map<number, string[]>();
  const restriction = copyRestriction(drafts, target, 'axes');
  for (let index = 0; index < Math.max(axisCount(to), axisCount(from)); index++) {
    const local = destination.find(a => a.n === index), other = source.find(a => a.n === index);
    if (!local && !other) continue;
    const a = local && describe(to, local), b = other && describe(from, other);
    const differs = !a || !b || (Object.keys(a) as (keyof Column)[]).some(key => a[key] !== b[key]);
    rows.push({ index, differs, left: target === 'left' ? a : b, right: target === 'left' ? b : a });
    if (!differs || restriction || !local || !other || !a || !b) continue;
    const skip = (text: string) => skipped.set(index, [...(skipped.get(index) ?? []), text]);
    const sensor = local.info.sensor, at = logicalAxisBase(index);
    if (!sameAxis(to, from, index) || a.source !== b.source || !local.info.visible || (to[at + 5] & 0x78) || to[at + 6] & 128 ||
        (local.link !== null && (!local.linked || !other.linked || !sameAxis(to, from, local.link)))) {
      skip('Use the axis editor to check visibility, sensor routing, direction, pairing or a combined or relative output.');
      continue;
    }
    const add = (key: Field, label: string, edit: Edit) => {
      const id = index + '-' + key;
      changes.push({ id, index, key, label, before: a[key], after: b[key] });
      edits.set(id, edit);
    };
    const field = (key: Field, label: string, f: Setting) => {
      if (a[key] === b[key]) return;
      const value = f.read(from);
      if (!supportedValue(f, value)) { skip(label + ' is outside the supported range.'); return; }
      add(key, label, draft => f.write(draft, value));
    };
    field('inverted', 'Direction', local.invert);
    if (local.low && a.low !== b.low) {
      if (slots.slice(0, axisCount(to)).some(n => linkedTo(to, n) === index || linkedTo(from, n) === index))
        skip('This deadzone is shared with another axis on at least one stick.');
      else field('low', local.info.centred ? 'Centre deadzone' : 'Low deadzone', local.low);
    }
    field('high', local.info.centred ? 'End deadzone' : 'High deadzone', local.high);
    if (to.length !== CLASSIC_SIZE)
      field('anti', 'Anti-deadzone', setting('Anti-deadzone', curveNumberAt(index) + 1, 0, 8, { scale: 0.1, ...verified }));
    if (a.gains === b.gains) continue;
    const reason = curveLimit(to, destination, beforeSwitches, sensor) || curveLimit(from, source, afterSwitches, sensor);
    if (reason) { skip(reason); continue; }
    const old = curveState(to, sensor), next = curveState(from, sensor);
    if (curveMode(old.index!).read(to) !== curveMode(next.index!).read(from)) { skip('The 99% modes differ.'); continue; }
    if (fallingIntervals(next.points).length) { skip('Review falling intervals in the curve editor.'); continue; }
    add('gains', 'Active curve gains', draft => storeGains(draft, sensor, next.points));
  }
  function apply(selected: ReadonlySet<string>) {
    if (restriction) throw new Error(restriction);
    if (!selected.size) throw new Error('Select at least one axis setting.');
    const draft = before.slice();
    for (const id of selected) {
      const edit = edits.get(id);
      if (!edit) throw new Error('Choose a compatible axis setting.');
      edit(draft);
    }
    return withFixedCrc(draft);
  }
  return { rows, changes, restriction, skipped, apply };
}
