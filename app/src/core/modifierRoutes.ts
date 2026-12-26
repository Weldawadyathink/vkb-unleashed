import type { LiveState } from './input';

/** Destinations are one-based line numbers. Keep out-of-range results visible
 * and never use them as offsets. Only the Boolean record indices are zero-based. */
export interface ButtonRoute {
  label: string;
  line: number | null;
  shift?: number;
  sub?: boolean;
}
export interface ButtonRoutes {
  source: number;
  name: 'Button' | 'ButtonS' | 'ButtonX' | 'ButtonM';
  sub?: number;
  modal?: number;
  records: number[];
  routes: ButtonRoute[];
  issues: string[];
}

/** Select a modifier combination only. The virtual and logical reports show
 * what the running profile actually emitted, possibly from another source. */
export function currentRoute(map: ButtonRoutes, live: Pick<NonNullable<LiveState>, 'tail' | 'shift1' | 'shift2' | 'subShifts'> | null) {
  if (!live?.tail || map.name === 'ButtonM') return;
  const held = +live.shift1 + 2 * +live.shift2;
  if (held === 3 && map.routes.some(r => r.shift)) return;
  const shift = map.routes.some(r => r.shift === held) ? held : 0;
  const sub = map.sub === undefined ? undefined : live.subShifts.includes(map.sub);
  return map.routes.find(r => r.shift === shift && r.sub === sub);
}

export function addSubShiftRoutes(map: ButtonRoutes, first: number, shifts: number) {
  const sub = 'SubShift ' + map.sub;
  map.routes.push({ label: 'Normal', line: map.source, sub: false, shift: 0 }, { label: sub, line: first, sub: true, shift: 0 });
  // Virtual buttons 3/4 and 5/6 are fixed pairs, even with just Shift 2 enabled.
  for (const shift of [1, 2]) if (shifts & shift) {
    const label = 'Shift ' + shift;
    map.routes.push({ label, line: first + 2 * shift - 1, sub: false, shift },
      { label: label + ' + ' + sub, line: first + 2 * shift, sub: true, shift });
  }
}

export function checkRouteRange(map: ButtonRoutes) {
  const last = map.routes.reduce((n, r) => Math.max(n, r.line ?? 0), 0);
  if (last > 128) map.issues.push('The output range reaches line ' + last + '. Choose a lower starting line to stay within 128.');
}
