import { combineModes, zoneFieldsAt, zoneInfoAt, zoneNames } from './axes';
import { ngCombine } from './v20';
import { ngGripLines } from './v20Grip';
import { NG_PAIR, NG_RECORD } from './block';
import { getBits, setBits } from './schema';
import { boundedIndex, choice, computed, setting, type Setting } from './settings';

export const routingTables = ['Combine', 'Zones', 'Thresholds'] as const;
export type RoutingTable = typeof routingTables[number];
const layout = { Combine: [0x288, 6], Zones: [0x2c0, 4], Thresholds: [0x2e0, 6] };
const limits = ['Off', 'Mono', 'Dual', 'Zone'];
const inputs = ['Physical', 'Virtual', 'Logical'];

export function routingRecord(table: RoutingTable, index: number) {
  const [offset, size] = layout[table];
  return { at: NG_RECORD + offset + boundedIndex(index, 8) * size, size };
}

function threshold(at: number, second: boolean): Setting {
  const value = at + (second ? 4 : 2), sign = second ? 3 : 2;
  return computed(second ? 'High threshold (%)' : 'Low threshold (%)', b => {
    const n = getBits(b, value, 0, 10);
    return (getBits(b, at + 1, sign, 1) && n ? -n : n) / 10;
  }, (b, n) => {
    setBits(b, value, 0, 10, Math.round(Math.abs(n) * 10));
    setBits(b, at + 1, sign, 1, +(n < 0));
  }, { key: 'threshold/' + value, min: second ? 0 : -100, max: 100, step: 0.1 });
}

export function routingFields(b: Uint8Array, table: RoutingTable, index: number): Setting[] {
  if (b.length !== NG_PAIR) throw new Error('Expected a complete V20 record pair.');
  const { at } = routingRecord(table, index);
  if (table === 'Combine') return [
    choice('Combine type', at + 1, 2, 5, combineModes),
    setting('First axis', at, 0, 5, { offset: 1 }),
    setting('Second axis', at, 5, 5, { offset: 1 }),
    choice('Direction', at + 1, 7, 1, ['Subtract', 'Add']),
    setting('Effect (%)', at + 2, 0, 10, { scale: 0.1, max: 100 }),
    choice('Mode', at + 3, 2, 1, ['1', '2']),
  ];
  if (table === 'Zones') return [setting('Input axis', at + 2, 0, 5, { offset: 1 }), ...zoneFieldsAt(b, at, 3)];
  return [
    choice('Threshold mode', at + 5, 5, 3, limits),
    choice('Input type', at + 1, 0, 2, inputs),
    setting('Input axis', at + 3, 2, 5, { offset: 1 }),
    threshold(at, false), threshold(at, true),
    choice('Hysteresis (%)', at + 5, 2, 3, ['0', '1', '3', '5']),
    setting('First virtual button', at, 0, 7, { offset: 1 }),
  ];
}

export function routingSummary(b: Uint8Array, table: RoutingTable, index: number) {
  if (b.length !== NG_PAIR) throw new Error('Expected a complete V20 record pair.');
  const { at, size } = routingRecord(table, index);
  let mode: number, name: string | undefined, detail: string, first = 0, count = 0;
  const issues: string[] = [];
  if (table === 'Combine') {
    mode = getBits(b, at + 1, 2, 5);
    name = combineModes[mode];
    const one = getBits(b, at, 0, 5) + 1, two = getBits(b, at, 5, 5) + 1;
    detail = 'Axes ' + one + ' and ' + two + ' · ' + getBits(b, at + 2, 0, 10) / 10 + '%';
    if (mode && one === two) issues.push('Both inputs use the same axis.');
  } else if (table === 'Zones') {
    const z = zoneInfoAt(b, at);
    mode = z.mode; name = zoneNames[mode]; first = z.first; count = z.length;
    detail = 'Axis ' + ((b[at + 2] & 31) + 1) + (mode === 3 ? ' · ' + z.count + ' zones' : '');
  } else {
    mode = b[at + 5] >> 5;
    name = limits[mode];
    const type = b[at + 1] & 3, low = threshold(at, false).read(b), high = threshold(at, true).read(b);
    detail = (inputs[type] ?? 'Unknown') + ' axis ' + (getBits(b, at + 3, 2, 5) + 1) + ' · ' + low + '% / ' + high + '%';
    first = (b[at] & 127) + 1;
    count = mode === 2 ? 2 : mode === 1 || mode === 3 ? 1 : 0;
    if (mode && !inputs[type]) issues.push('Unknown input type. Check the stored value.');
    if ((mode === 2 || mode === 3) && low > high) issues.push('The low threshold exceeds the high threshold.');
  }
  if (!name) issues.push('Stored mode ' + mode + ' is unrecognized.');
  if (first + count - 1 > 128) issues.push('The output range extends past virtual button 128.');
  return { at, size, mode, name: name ?? 'Stored mode ' + mode, detail, first, count, issues };
}

export function routingPlan(b: Uint8Array) {
  const routes = routingTables.flatMap(table => Array.from({ length: 8 }, (_, index) =>
    ({ table, index, ...routingSummary(b, table, index), axes: [] as number[] })));
  // The first eight entries are the shared Combine table. The selector is
  // one-based and values 9–15 are reserved, never indices in the Zones table.
  for (let i = 0; i < 32; i++) {
    const n = ngCombine(i).read(b);
    if (n >= 1 && n <= 8) routes[n - 1].axes.push(i + 1);
  }
  const grip = ngGripLines(b).filter(p => p.active && p.number <= 128);
  for (const route of routes) {
    if (route.table === 'Combine') {
      if (route.mode && !route.axes.length) route.issues.push('No virtual axis uses this combine assignment.');
      if (!route.mode && route.axes.length) route.issues.push('This rule is off but selected by virtual axes ' + route.axes.join(', ') + '.');
    }
    if (!route.count) continue;
    for (const { label, number } of grip) if (number >= route.first && number < route.first + route.count)
      route.issues.push('Shares virtual button ' + number + ' with ' + label + '.');
    for (const other of routes) {
      if (other === route || !other.count || route.first >= other.first + other.count ||
          other.first >= route.first + route.count) continue;
      route.issues.push('Shares virtual buttons with ' + other.table + ' ' + (other.index + 1) + '.');
    }
  }
  return routes;
}
