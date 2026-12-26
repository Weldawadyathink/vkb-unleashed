import { TECS_SETS, TECS_SLOTS } from './detentBank';
import { ambiguousDetents } from './detentGuard';
import { BLOCK_SIZE } from './block';
import { getBits, setBits } from './schema';
import { boundedIndex, choice, flag, setting } from './settings';

export const STECS_TYPES = ['Off', 'L · Idle', 'L · Afterburner', 'V', 'W'];
export const TECS_TYPES = ['Off', 'Idle', 'Afterburner', 'V', 'Idle ×2', 'Afterburner ×2', 'Afterburner ×3'];
export const EVENTS = ['Off', '== · In zone', '>< · Outside', '>= · At or above', '<= · At or below',
  '> · Above', '< · Below', '1>.<2 · Both sides'];
export type Throttle = 'stecs' | 'tecs' | 'tecsXT';
export type DetentFormat = Throttle | 'dtb';
const HEADER = 0xb00, BASIC = 0xb10, EXTENDED = 0xc00, POOL = 0xd80;
const ROW = 6, CAPACITY = 64;
export const ENABLED = flag('Enable detents', HEADER + 3, 7);
export const NEW_DETENTS = flag('Extended detents', HEADER + 11, 7);
export const activeSet = (b: Uint8Array) => getBits(b, HEADER + 11, 0, 4);
export const extended = (b: Uint8Array, family: Throttle) => family === 'tecs' && !!NEW_DETENTS.read(b);
export const typeLabels = (family: DetentFormat) => family === 'stecs' ? STECS_TYPES : TECS_TYPES;

export function throttleFamily(pid?: number, name = ''): Throttle | undefined {
  if (pid != null) {
    if ((pid >= 0x12b && pid <= 0x12e) || (pid >= 0x136 && pid <= 0x13d)) return 'stecs';
    if (pid === 0x13e || pid === 0x13f) return 'tecs';
  }
  if (/\bstecs\b/i.test(name)) return 'stecs';
}

export type DetentLayout = Throttle | 'unconfirmed';
export function detentLayout(pid?: number, name = ''): DetentLayout | undefined {
  return ambiguousDetents(pid) ? 'unconfirmed' : throttleFamily(pid, name);
}

export const tecsControls = [
  flag('Clutch', HEADER + 3, 5),
  setting('Static hysteresis (%)', HEADER + 2, 3, 5, { scale: 0.1, max: 3 }),
  setting('Dynamic hysteresis (%)', HEADER + 3, 0, 5, { scale: 0.1, max: 3 }),
  setting('Speed threshold (%)', HEADER, 0, 7, { scale: 0.1, max: 12.5 }),
  setting('Pulse (ms)', HEADER + 1, 0, 5, { scale: 10, max: 300 }),
  setting('Static pulse (ms)', HEADER + 1, 6, 5, { scale: 10, max: 300 }),
  setting('Minimum PWM', HEADER + 10, 0, 8, { max: 128 }),
  setting('Backlash', HEADER + 7, 4, 4),
  setting('First reset button', HEADER + 12, 0, 8, { offset: 1, max: 128 }),
];

export const totalSets = (b: Uint8Array, family: Throttle) =>
  family === 'tecsXT' ? TECS_SETS : extended(b, family) ? 16 : 10;

export function makeActive(b: Uint8Array, set: number, family: Throttle) {
  setBits(b, HEADER + 11, 0, 4, boundedIndex(set, totalSets(b, family)));
}

export function detentReview(b: Uint8Array, family?: DetentLayout) {
  if (family === 'unconfirmed') return [];
  if (b.length !== BLOCK_SIZE || !ENABLED.read(b)) return [];
  const layout = family ?? (NEW_DETENTS.read(b) ? 'tecs' : 'stecs');
  const sets = totalSets(b, layout);
  const issues: string[] = [];
  if (activeSet(b) >= sets) issues.push('The active detent set is outside the selected table.');
  try {
    for (let i = 0; i < sets; i++) {
      for (const warning of detentWarnings(b, layout, i)) issues.push('Set ' + (i + 1) + ' · ' + warning);
    }
  } catch {
    issues.push('The extended detent table has invalid offsets. Inspect the original profile before applying.');
  }
  return issues;
}

/** The extended table stores one-based offsets. Adjacent offsets delimit a variable-length set. */
export function detentPool(b: Uint8Array) {
  const offsets: number[] = [];
  if (b.length < POOL + 50) throw new Error('Incomplete detent data.');
  for (let i = 0; i < 50; i++) {
    const n = b[POOL + i];
    if (!n) break;
    const previous = offsets.at(-1) ?? 0;
    if ((!i && n !== 1) || n > CAPACITY + 1 || n - 1 < previous || n - 1 > previous + 5)
      throw new Error('Invalid detent table offsets. Existing data has been preserved.');
    offsets.push(n - 1);
  }
  const used = offsets.at(-1) ?? 0;
  return { offsets, used, available: CAPACITY - used };
}

export function detentAddresses(b: Uint8Array, set: number, family: Throttle) {
  const variable = extended(b, family);
  boundedIndex(set, totalSets(b, family));
  if (family === 'tecsXT') {
    if (b.length !== BLOCK_SIZE) throw new Error('Choose an XT2 profile.');
    return Array.from({ length: TECS_SLOTS }, (_, i) => BASIC + (set * TECS_SLOTS + i) * 8);
  }
  if (!variable) return Array.from({ length: 4 }, (_, i) => BASIC + (set * 4 + i) * ROW);
  const { offsets } = detentPool(b);
  const start = offsets[set] ?? 0;
  return Array.from({ length: (offsets[set + 1] ?? start) - start }, (_, i) => EXTENDED + (start + i) * ROW);
}

function validateAddress(b: Uint8Array, at: number, format?: DetentFormat) {
  const wide = format === 'tecsXT' || format === 'dtb';
  const valid = format === 'dtb' ? at >= 0x6a8 && at < BLOCK_SIZE && (at - 0x6a8) % 8 === 0 :
    format === 'tecsXT' ? at >= BASIC && at < BASIC + TECS_SETS * TECS_SLOTS * 8 && (at - BASIC) % 8 === 0 :
    at >= BASIC && at < EXTENDED && (at - BASIC) % ROW === 0 ||
    at >= EXTENDED && at < POOL && (at - EXTENDED) % ROW === 0;
  if (!Number.isInteger(at) || !valid || at + (wide ? 8 : ROW) > b.length)
    throw new Error('Select an existing detent.');
}

export function readDetent(b: Uint8Array, at: number, format?: DetentFormat) {
  validateAddress(b, at, format);
  return {
    type: getBits(b, at, 0, 3),
    position: getBits(b, at, 3, 10) / 10,
    width: getBits(b, at + 1, 5, 8) / 10,
    event: b[at + 2] >> 5, correction: (b[at + 3] >> 1) - 1,
    button: b[at + 4] & 127, pulse: !!(b[at + 4] & 128), soft: !!(b[at + 5] & 1),
  };
}

export function eventLines(detent: ReturnType<typeof readDetent>) {
  const { button, event } = detent;
  return !button || !event || !detent.type ? [] :
    Array.from({ length: event === 7 ? 4 : 2 }, (_, i) => button + i);
}

export function detentControls(b: Uint8Array, at: number, family: DetentFormat) {
  const row = readDetent(b, at, family);
  const tecs = family !== 'stecs';
  return {
    type: choice('Detent type', at, 0, 3, typeLabels(family)),
    position: setting('Position (%)', at, 3, 10, { min: 1, max: 99.9, scale: 0.1 }),
    width: setting('Width (%)', at + 1, 5, 8, { min: tecs ? 5 : 2, max: 25, scale: 0.1 }),
    correction: setting('Curve correction (%)', at + 3, 1, 7, { offset: -1, max: 100, hint: '−1 turns correction off' }),
    event: choice('Event', at + 2, 5, 3, EVENTS),
    pulse: flag('Pulse mode', at + 4, 7), soft: flag('Soft detent', at + 5, 0),
    button: setting('First event line', at + 4, 0, 7, { max: row.event === 7 ? 125 : 127, hint: '0 disables button output' }),
  };
}

export function clearDetent(b: Uint8Array, at: number, family?: Throttle) {
  validateAddress(b, at, family);
  if (family === 'tecsXT') {
    b.fill(0, at, at + 3);
    b[at + 3] &= 1;
    b[at + 4] = 0;
    b[at + 5] &= 0xfe;
    return;
  }
  b.fill(0, at, at + ROW);
}

/** Move only indexed records. Never silently overwrite an unknown tail or an invalid offset table. */
export function resizeSet(b: Uint8Array, set: number, change: { append: true } | { remove: number }) {
  if (!extended(b, 'tecs')) throw new Error('The extended table is not active.');
  const rows = detentAddresses(b, set, 'tecs');
  const { offsets, used, available } = detentPool(b);
  const grow = 'append' in change;
  if (grow && (!available || rows.length >= 5)) throw new Error('This set or the detent pool is full.');
  if (grow && b.subarray(EXTENDED + used * ROW, EXTENDED + (used + 1) * ROW).some(Boolean))
    throw new Error('The next pool record contains unindexed data. No changes made.');
  const end = EXTENDED + used * ROW;
  const at = grow ? EXTENDED + (offsets[set + 1] ?? used) * ROW : rows[boundedIndex(change.remove, rows.length)];
  if (grow) {
    for (let i = offsets.length; i <= set + 1; i++) {
      if (b[POOL + i]) throw new Error('Unexpected data after the detent table.');
      offsets.push(used);
    }
    b.copyWithin(at + ROW, at, end);
    clearDetent(b, at);
  } else {
    b.copyWithin(at, at + ROW, end);
    clearDetent(b, end - ROW);
  }
  for (let i = set + 1; i < offsets.length; i++) offsets[i] += grow ? 1 : -1;
  b.set(offsets.map(n => n + 1), POOL);
  return at;
}

export function copySet(b: Uint8Array, from: number, to: number, family: Throttle) {
  if (from === to) throw new Error('Choose a different set.');
  const source = detentAddresses(b, from, family);
  let dest = detentAddresses(b, to, family);
  if (family === 'tecsXT') {
    b.copyWithin(dest[0], source[0], source[0] + TECS_SLOTS * 8);
    b.copyWithin(0x740 + to * 16, 0x740 + from * 16, 0x740 + (from + 1) * 16);
    return;
  }
  const records = source.map(at => b.slice(at, at + ROW));
  const tmp = b.slice();
  while (dest.length !== source.length) {
    resizeSet(tmp, to, dest.length > source.length ? { remove: dest.length - 1 } : { append: true });
    dest = detentAddresses(tmp, to, family);
  }
  records.forEach((record, i) => tmp.set(record, dest[i]));
  b.set(tmp);
}

export function setType(b: Uint8Array, at: number, family: DetentFormat, index: number, type: number) {
  boundedIndex(index, 5);
  const row = readDetent(b, at, family), fields = detentControls(b, at, family);
  fields.type.write(b, type);
  if (type && !row.type) {
    if (!row.position) fields.position.write(b, [20, 40, 60, 80, 90][index]);
    if (!row.width) fields.width.write(b, family === 'stecs' ? 2 : 5);
  }
}

/** Set_Detent uses signed 14-bit readings, quantized to tenths of a percent before averaging. */
export function throttleTenths(value: number) {
  if (!Number.isInteger(value)) throw new Error('Invalid raw sensor reading.');
  return Math.floor((Math.max(-8192, Math.min(8191, value)) + 8192) * 1000 / 16384);
}
export function measureDetent(left: number, right: number, family: Throttle) {
  const a = throttleTenths(left), b = throttleTenths(right);
  const position = Math.floor((a + b) / 2) / 10;
  const measured = (Math.abs(b - a) + 2) / 10;
  if (measured > 25 || position < 1) throw new Error('The edges are outside the detent range. Measure again.');
  // Match the editor's minimum width rather than wrapping a value in the eight-bit field.
  return { position, measured, width: Math.max(measured, family === 'stecs' ? 2 : 5) };
}

export function detentWarnings(b: Uint8Array, family: Throttle, set: number) {
  return detentRowWarnings(detentAddresses(b, set, family).map(at => readDetent(b, at, family)), family);
}

export function detentRowWarnings(rows: ReturnType<typeof readDetent>[], family: DetentFormat) {
  const used = new Map<number, number>(), warnings: string[] = [];
  rows.forEach((row, i) => {
    if (!row.type) return;
    const label = 'Detent ' + (i + 1);
    if (!typeLabels(family)[row.type]) warnings.push(label + ' has a type unavailable on this device.');
    if (row.position < 1 || row.position > 99.9 || row.width < (family === 'stecs' ? 2 : 5) || row.width > 25)
      warnings.push(label + ' is outside the supported position or width range.');
    if (row.event && !row.button) warnings.push(label + ' has an event but no button output.');
    for (const line of eventLines(row)) {
      if (line > 128) { warnings.push(label + ' would use button lines past 128.'); break; }
      if (used.has(line)) warnings.push('Line ' + line + ' is shared by detents ' + used.get(line) + ' and ' + (i + 1) + '.');
      used.set(line, i + 1);
    }
    for (let j = 0; j < i; j++) {
      const other = rows[j];
      if (other.type && Math.abs(row.position - other.position) < (row.width + other.width) / 2 - 1e-7)
        warnings.push(label + ' overlaps detent ' + (j + 1) + '.');
    }
  });
  return warnings;
}
