import { boundedIndex, computed, type Setting } from './settings';

// Old macro banks have a one-byte timing code. Bits 5–7 are unrelated
// storage. Setters in RefreshMacrosesConfig (0x0071C654) preserve them.
export const LEGACY_ENABLE = 0x3b0;
export const legacyTimeAt = (set: number) => 0x3b8 + boundedIndex(set, 8);
const intervals = [16, 25, 50, 100, 150, 250, 500, 1000];
const releases = ['10 ms', 'One quarter', 'One half', 'All but 10 ms'];

export function legacyDurations(code: number) {
  const total = intervals[code >> 2 & 7];
  const up = [10, total >> 2, total >> 1, total - 10][code & 3];
  return { press: total - up, release: up };
}

export const legacyTiming = (b: Uint8Array, set: number) => legacyDurations(~b[legacyTimeAt(set)]);
export function setLegacyCode(b: Uint8Array, set: number, code: number) {
  const at = legacyTimeAt(set);
  b[at] = (b[at] & 0xe0) | (~boundedIndex(code, 32) & 31);
}

export function legacyFields(set: number): Setting[] {
  const at = legacyTimeAt(set);
  return [
    computed('Repeat interval', b => ~b[at] >> 2 & 7, (d, v) => setLegacyCode(d, set, v << 2 | (~d[at] & 3)),
      { key: 'repeat/' + set, choices: intervals.map(t => t + ' ms') }),
    computed('Release interval', b => ~b[at] & 3, (d, v) => setLegacyCode(d, set, (~d[at] & 28) | v),
      { key: 'release/' + set, choices: releases }),
  ];
}

/** VKBDevCfg CheckMacroOldFormat (0x0041FC78) truncates both intervals to
 * 10 ms ticks and treats a 1/1 tick result as 10/10. Keep the discrepancy
 * visible to the user, including any zero-length press. */
export function convertedDurations(b: Uint8Array, set: number) {
  const original = legacyTiming(b, set);
  let press = Math.floor(original.press / 10) * 10;
  let release = Math.floor(original.release / 10) * 10;
  if (press === 10 && release === 10) press = release = 100;
  return { original, press, release, changed: press !== original.press || release !== original.release };
}

/** Only an exact duration match is suitable for copying between formats.
 * Do not silently apply the vendor conversion while pasting actions. */
export function exactLegacyCode(press: number, release: number) {
  for (let code = 0; code < 32; code++) {
    const t = legacyDurations(code);
    if (t.press === press && t.release === release) return code;
  }
  throw new Error('These durations have no exact legacy timing. Use the destination timings or choose a matching repeat and release.');
}
