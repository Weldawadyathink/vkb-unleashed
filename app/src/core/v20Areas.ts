import { NG_PAIR, NG_RECORD } from './block';
import { checkPair, ngDifferences } from './v20';
import { boundedIndex } from './settings';

// Each editable bit belongs to exactly one group. Keep physical and virtual
// assignments together because some encoders and generators span records.
export const ngAreas = [
  'Axis settings', 'Response curves', 'Routing and grip', 'Buttons and hats', 'Boolean rules', 'Profile lighting', 'Shared lighting',
  'Controller settings', 'External modules', 'Unit bindings',
] as const;
export type NgArea = typeof ngAreas[number];
const bits = new Uint8Array(NG_PAIR);
const group = new Uint8Array(NG_PAIR);
function table(area: NgArea, start: number, count: number, mask: number[]) {
  for (let i = 0; i < mask.length * count; i++) {
    const at = start + i;
    bits[at] = mask[i % mask.length];
    group[at] = ngAreas.indexOf(area);
  }
}

const profile = NG_RECORD;
table('Axis settings', profile + 0x20, 32, [0xf4, 0xff, 0xff, 0xff, 0xff, 0xd1, 0xe0, 0xff, 0x1f, 0xff, 0, 0]);
table('Axis settings', profile + 0x1a0, 32, [0xbf, 0xff, 0x0f, 0xff]);
table('Response curves', profile + 0x220, 80, [0xff]);
table('Routing and grip', profile + 0x288, 8, [0xff, 0xff, 0xff, 0x07, 0, 0]);
table('Routing and grip', profile + 0x2b8, 1, [0xff, 0xff, 0xff, 0x07, 0, 0xff, 0x3f, 0x1f]);
table('Routing and grip', profile + 0x2c0, 8, [0xff, 0xff, 0x1f, 0]);
table('Routing and grip', profile + 0x2e0, 8, [0x7f, 0x0f, 0xff, 0x7f, 0xff, 0xff]);
table('Buttons and hats', profile + 0x0c, 1, [1]);
table('Buttons and hats', profile + 0x270, 4, [0xff, 0xff, 0xff, 0x0f, 0xff, 0]);
table('Buttons and hats', profile + 0x6c0, 128 * 2, [0xff]);
table('Buttons and hats', profile + 0x800, 128 * 3, [0xff]);
table('Buttons and hats', profile + 0x9e0, 128 * 3, [0xff]);
table('Boolean rules', profile + 0x470, 30, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x3f]);
table('Shared lighting', 0x3e, 8, [0x3f]);
table('Shared lighting', 0x10e, 32 * 6, [0xff]);
table('Profile lighting', profile + 0x3f8, 20 * 6, [0xff]);
table('Controller settings', 0x0b, 1, [0x7c, 0, 0, 0x74, 0x03]);
table('Controller settings', 0x10, 1, [0x3f, 0xff, 0xff, 0xfd, 0xff, 0xff, 0xff, 0xff,
  0xff, 0xff, 0x7f, 0, 0x7f, 0xff, 0x3f, 0x80]);
table('Controller settings', 0x20, 1, [0xff, 0xff, 0, 0, 0x1f, 0x07]);
table('Controller settings', 0x34, 1, [7, 0, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
table('External modules', 0x26, 2, [0xff]);
table('External modules', 0x46, 3, [0xff]);
table('External modules', 0x4e, 8, [
  0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 7,
  0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
  0, 0, 0xff, 0, 0, 0, 0, 0,
]);
table('Unit bindings', 0x800, 24, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0, 0]);

/** Bits eligible for section restore at an absolute offset in the raw pair. */
export function ngRestoreMask(at: number) {
  return bits[boundedIndex(at, NG_PAIR)];
}

export function ngWritePlan(original: Uint8Array, draft: Uint8Array) {
  const changes = ngDifferences(checkPair(original), checkPair(draft));
  if (!changes.length) throw new Error('There are no V20 changes to write.');
  if (changes.some(at => (draft[at] ^ original[at]) & ~bits[at]))
    throw new Error('This change includes protected V20 data. Export a file for review.');
  const global = changes.filter(at => at < NG_RECORD).length;
  return { global, profile: changes.length - global };
}

export function ngRestorePlan(current: Uint8Array, copy: Uint8Array, areas: readonly NgArea[]) {
  const next = checkPair(current).slice();
  const enabled = ngAreas.map(area => areas.includes(area));
  const counts = ngAreas.map(() => 0);
  let preserved = 0, changed = 0;
  for (const i of ngDifferences(current, checkPair(copy))) {
    const difference = current[i] ^ copy[i];
    const editable = difference & bits[i];
    if (difference !== editable) preserved++;
    if (!editable) continue;
    counts[group[i]]++;
    if (enabled[group[i]]) {
      next[i] ^= editable;
      changed++;
    }
  }
  const available = ngAreas.map((area, i) => ({ area, bytes: counts[i] })).filter(row => row.bytes);
  let issue = '';
  try { checkPair(next); }
  catch { issue = 'These sections would produce an empty or duplicate record. Change the selection.'; }
  return { available, next, preserved, changed, issue };
}
