import { NG_PAIR } from './block';
import { unitTypes, type Unit } from './commands';
import { boundedIndex, choice, setting } from './settings';

export const ngUnitCount = 24;
export const ngUnitAddress = (i: number) => 0x800 + 8 * boundedIndex(i, ngUnitCount);

// TForm27::UnitSync, 0.93.89 and 0.94.52. Counts and starts use distinct
// bit widths. The last two bytes are deliberately left alone.
export function ngUnitFields(i: number) {
  const at = ngUnitAddress(i);
  return {
    type: choice('Unit type', at, 0, 6, unitTypes),
    width: setting('Width in cells', at + 4, 0, 3, { offset: 1 }),
    height: setting('Height in cells', at + 4, 3, 2, { offset: 1, max: 3 }),
    screen: choice('LCD type', at + 4, 5, 3, ['None', '160 × 80', '160 × 160']),
    image: setting('Image ID', at + 5, 0, 8, { offset: 1, max: 255 }),
    axes: setting('Axes', at, 6, 3), buttons: setting('Buttons', at + 1, 1, 4), encoders: setting('Encoders', at + 1, 5, 2),
    axis: setting('First axis', at + 1, 7, 5, { offset: 1 }),
    button: setting('First button', at + 2, 4, 7, { offset: 1 }),
    encoder: setting('First encoder', at + 3, 3, 5, { offset: 1 }),
  };
}

const resources = [
  ['axes', 'axis', 32], ['buttons', 'button', 128], ['encoders', 'encoder', 32],
] as const;
export type UnitChange = { unit: number; resource: typeof resources[number][0]; count: number; from: number; to: number };

/** Independent numbering follows TForm27::btn_BindClick. UnitsAutoCfg
 * instead makes room for each encoder before the unit's normal buttons.
 * Both previews leave the profile and unused binding fields alone. */
export function ngAllocation(data: Uint8Array, reserveEncoders = false) {
  if (data.length !== NG_PAIR) throw new Error('Open a complete V20 pair to edit unit bindings.');
  const next = data.slice();
  const totals = { axes: 0, buttons: 0, encoders: 0 };
  const occupied = { axes: new Map<number, number>(), buttons: new Map<number, number>(), encoders: new Map<number, number>() };
  const changes: UnitChange[] = [];
  const pairs: { unit: number; encoder: number; first: number }[] = [];
  const gaps: number[] = [];
  let contacts = 0;
  const warnings = new Set<string>(), blockers = new Set<string>();
  const units = Array.from({ length: ngUnitCount }, (_, i) => {
    const fields = ngUnitFields(i);
    const type = fields.type.read(data);
    const name = unitTypes[type] ?? ('Type ' + type);
    const unit = i + 1;
    const ranges: string[] = [];
    if (!type) return { unit, name, type, ranges };
    if (!unitTypes[type]) blockers.add('Unit ' + unit + ' has an unknown type. Keep its assignments intact.');
    if (reserveEncoders) {
      const count = fields.encoders.read(data);
      if (count && (contacts & 1)) gaps.push(++contacts);
      for (let n = 0; n < count; n++) {
        pairs.push({ unit, encoder: totals.encoders + n + 1, first: contacts + 1 });
        contacts += 2;
      }
    }
    for (const [key, start, limit] of resources) {
      const count = fields[key].read(data);
      if (!count) continue;
      const from = fields[start].read(data), end = from + count - 1;
      ranges.push(key + ' ' + from + (count > 1 ? '–' + end : ''));
      if (end > limit) warnings.add('Unit ' + unit + ' exceeds the limit of ' + limit + ' ' + key + '.');
      for (let n = from; n <= end; n++) {
        const other = occupied[key].get(n);
        if (other) warnings.add('Units ' + other + ' and ' + unit + ' share ' + key + '.');
        else occupied[key].set(n, unit);
      }
      const to = (key === 'buttons' ? contacts : totals[key]) + 1;
      totals[key] += count;
      if (key === 'buttons') contacts += count;
      if (totals[key] > limit) blockers.add('The selected units need more than ' + limit + ' ' + key + '. Reduce the counts first.');
      else if (from !== to && to + count - 1 <= limit) {
        fields[start].write(next, to);
        changes.push({ unit, resource: key, count, from, to });
      }
    }
    return { unit, name, type, ranges };
  });
  if (reserveEncoders && contacts > 128)
    blockers.add('These buttons, encoder pairs and alignment gaps need ' + contacts + ' contacts. The limit is 128.');
  return { units, totals, contacts, pairs, gaps, warnings: [...warnings], blockers: [...blockers], changes, next: blockers.size ? null : next };
}

/** Compare the separate Get UNITS triples with the stored eight-byte slots.
 * A missing unit can be temporarily absent. Never clear or reassign one based
 * on absence alone. Bindings and display fields are edited independently. */
export function ngInventoryPlan(data: Uint8Array, inventory: readonly Unit[], selected: ReadonlySet<number>) {
  if (data.length !== NG_PAIR) throw new Error('Open a complete V20 pair to compare unit counts.');
  const found = new Map<number, Unit>();
  for (const unit of inventory) {
    const i = boundedIndex(unit.index, ngUnitCount);
    if (found.has(i) || !unit.type) throw new Error('Invalid or duplicate unit in the inventory.');
    found.set(i, unit);
  }
  const next = data.slice();
  const rows = Array.from({ length: ngUnitCount }, (_, index) => {
    const f = ngUnitFields(index);
    const current = { type: f.type.read(data), axes: f.axes.read(data),
      buttons: f.buttons.read(data), encoders: f.encoders.read(data) };
    const reported = found.get(index);
    let reason = '';
    if (!reported) reason = 'Missing from the inventory. Kept unchanged.';
    else if (!unitTypes[reported.type] || !unitTypes[current.type]) reason = 'Unknown unit type. Kept unchanged.';
    else if (reported.type === current.type && resources.every(([key]) => current[key] === reported[key])) reason = 'Matches';
    if (selected.has(index)) {
      if (reason || !reported) throw new Error('Choose a changed, supported unit.');
      f.type.write(next, reported.type);
      for (const [key] of resources) f[key].write(next, reported[key]);
    }
    return { index, current, reported, reason };
  }).filter(row => row.current.type || row.reported);
  if (selected.size > rows.length || [...selected].some(i => !found.has(i))) throw new Error('Unknown unit selection.');
  const { warnings, totals } = ngAllocation(next);
  const blockers = resources.filter(([key, , limit]) => totals[key] > limit).map(([key, , limit]) =>
    'These units need more than ' + limit + ' ' + key + '.');
  return { rows, warnings, totals, blockers, next: blockers.length ? null : next };
}
