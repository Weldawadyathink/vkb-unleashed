import { NG_PAIR } from './block';
import type { LiveState } from './input';
import { modalSwitches } from './logic';
import { outputName } from './outputs';
import { owners, physicalOf, unavailableFunction } from './physical';
import { physicalEntry } from './schema';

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

export function buttonRoutes(b: Uint8Array) {
  const result = new Map<number, ButtonRoutes>();
  if (b.length === NG_PAIR) return result;
  const owner = owners(b);
  let switches: ReturnType<typeof modalSwitches> | undefined;
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== i) continue;
    const kind = physicalOf(b, i);
    if (kind !== 'button' && kind !== 'buttonX' && kind !== 'subButton' && kind !== 'modal') continue;
    const at = physicalEntry(i), code = b[at], first = (b[at + 1] & 127) + 1, source = i + 1;
    const map: ButtonRoutes = { source, name: 'Button', records: [], routes: [], issues: [] };
    const { routes, issues } = map;
    if (kind === 'button') {
      const moved = (id: number) => id === 128 ? source : id;
      const s1 = moved((code & 127) + 1), s2 = moved(first);
      if (s1 === source && s2 === source) continue;
      routes.push({ label: 'Normal', line: source, shift: 0 }, { label: 'Shift 1', line: s1, shift: 1 },
        { label: 'Shift 2', line: s2, shift: 2 });
    } else if (kind === 'modal') {
      map.name = 'ButtonM';
      const number = code & 7;
      map.modal = number;
      const matches = (switches ??= modalSwitches(b)).filter(m => m.number === number);
      map.records = matches.map(m => m.rule);
      const reason = unavailableFunction(b, kind);
      if (reason) issues.push(reason);
      else if (number > 4) issues.push('Choose a modal switch from 1 to 4.');
      else if (!matches.length) issues.push('Set up modal switch ' + number + ' in Boolean logic.');
      else if (matches.length > 1) issues.push('More than one record defines modal switch ' + number + '. Give each switch a unique number.');
      else if (matches[0].positions > 8) issues.push('Set the modal switch to at most eight positions.');
      else {
        const { neutral, positions, shifted } = matches[0];
        for (let bank = 0; bank < (shifted ? 2 : 1); bank++) {
          for (let p = 0; p < positions; p++) {
            // NJoy32 §7.16 shows Neutral and Shift separately. It doesn't
            // establish the shifted destination of the unmodified contact.
            const start = first + bank * positions - (neutral ? 1 : 0);
            const line = neutral && p === 0 ? (bank ? null : source) : start + p;
            routes.push({ label: 'Position ' + (p + 1) + (bank ? ' + Shift' : ''), line });
          }
        }
      }
    } else {
      map.name = kind === 'buttonX' ? 'ButtonX' : 'ButtonS';
      map.sub = kind === 'buttonX' ? 7 : code & 7;
      const sub = 'SubShift ' + map.sub;
      routes.push({ label: 'Normal', line: source, sub: false, shift: 0 }, { label: sub, line: first, sub: true, shift: 0 });
      // Virtual buttons 3/4 and 5/6 are fixed pairs, even with just Shift 2 enabled.
      if (kind === 'buttonX') for (const shift of [1, 2]) if (code & shift) {
        const label = 'Shift ' + shift;
        routes.push({ label, line: first + 2 * shift - 1, sub: false, shift },
          { label: label + ' + ' + sub, line: first + 2 * shift, sub: true, shift });
      }
    }
    const last = routes.reduce((n, r) => Math.max(n, r.line ?? 0), 0);
    if (last > 128) issues.push('The output range reaches line ' + last + '. Choose a lower starting line to stay within 128.');
    result.set(source, map);
  }
  return result;
}

export function routeWarnings(b: Uint8Array) {
  return Array.from(buttonRoutes(b).values()).flatMap(m => m.issues.map(s => m.name + ' on line ' + m.source + ' · ' + s));
}

export function routeDescription(b: Uint8Array, line: number | null) {
  if (line === null) return 'Check on hardware';
  return 'Line ' + line + ' · ' + (line > 128 ? 'Out of range' : outputName(b, line - 1));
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
