import { NG_PAIR, NG_RECORD } from './block';
import { choice, flag, setting } from './settings';
import type { routingPlan } from './v20Routing';

// The profile stores two separate records. Byte 0x2BC between them is reserved.
// Trigger axis, level and first line occupy 16 consecutive bits.
const trigger = NG_RECORD + 0x2b8, brake = NG_RECORD + 0x2bd;
const enableTrigger = flag('Enable folding trigger', trigger + 3, 0);
const enableBrake = flag('Enable brake lever', brake, 0);
const triggerFirst = setting('First trigger line', trigger + 1, 1, 7, { offset: 1 });
const brakeFirst = setting('First brake line', brake, 1, 7, { offset: 1 });
const armed = setting('Armed threshold', trigger, 5, 4, { min: 1 });
const fire = setting('Fire threshold', trigger + 2, 3, 3, { min: 1 });
const level = setting('Brake threshold', brake + 1, 3, 3, { min: 1 });
const positions = [
  flag('Safe', trigger + 2, 0), flag('Fire 1', trigger + 2, 1),
  flag('Fire 2', trigger + 2, 2), flag('Armed', trigger + 2, 6),
];
const limits = [enableBrake, flag('Low limit', brake + 1, 1), flag('High limit', brake + 1, 2)];

export const ngGripRecords = [
  {
    name: 'Folding trigger', at: trigger, size: 4, first: triggerFirst, enable: enableTrigger, positions,
    thresholds: [armed, fire],
    fields: [enableTrigger, setting('Trigger axis', trigger, 0, 5, { offset: 1 }), triggerFirst, ...positions,
      flag('Pulse on Safe and Armed', trigger + 2, 7), choice('Fire mode', trigger + 3, 1, 2, ['M0', 'M1', 'M2']), armed, fire],
  },
  {
    name: 'Brake lever', at: brake, size: 3, first: brakeFirst, enable: enableBrake, positions: limits, thresholds: [level],
    fields: [enableBrake, setting('Brake axis', brake + 2, 0, 5, { offset: 1 }), brakeFirst, ...limits.slice(1),
      flag('Brake pulse', brake + 1, 0), level],
  },
];

export function ngGripLines(b: Uint8Array) {
  if (b.length !== NG_PAIR) throw new Error('Expected a complete V20 record pair.');
  return ngGripRecords.flatMap(record => record.positions.map((field, index) => ({
    record, number: record.first.read(b) + index, active: !!record.enable.read(b) && !!field.read(b),
    label: field === enableBrake ? 'Brake' : field.label,
  })));
}

export function ngGripPlan(b: Uint8Array, routes: ReturnType<typeof routingPlan>) {
  const all = ngGripLines(b);
  return ngGripRecords.map(record => {
    const lines = all.filter(p => p.record === record);
    const active = lines.filter(p => p.active);
    const issues: string[] = [];
    if (record.enable.read(b)) {
      if (!active.length) issues.push('Select at least one position to generate button events.');
      for (const field of record.thresholds) if (!field.read(b)) issues.push(field.label + ' should be at least 1.');
    }
    for (const { number, label } of active) {
      if (number > 128) {
        issues.push(label + ' is outside the 128 available lines.');
        continue;
      }
      const other = all.find(p => p.record !== record && p.active && p.number === number);
      if (other) issues.push(label + ' shares line ' + number + ' with ' + other.label + '.');
      for (const route of routes) if (number >= route.first && number < route.first + route.count)
        issues.push(label + ' shares line ' + number + ' with ' + route.table + ' ' + (route.index + 1) + '.');
    }
    return { ...record, lines, issues };
  });
}
