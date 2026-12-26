import { LEGACY_ENABLE, legacyDurations, setLegacyCode } from './legacyTimes';
import { convertLegacyBank, enableBank, TIME_SETS, timing, validTiming, validateBank } from './macros';

function nearestLegacyCode(press: number, release: number) {
  let best = 0, min = Infinity;
  for (let code = 0; code < 32; code++) {
    const t = legacyDurations(code);
    const distance = (t.press - press) ** 2 + (t.release - release) ** 2;
    if (distance < min) { min = distance; best = code; }
  }
  return best;
}

/** Build a separate, disabled draft. Conversions can be lossy in both
 * directions. Callers show every proposed duration before accepting it. */
export function planConversion(source: Uint8Array, legacy: boolean) {
  const next = validateBank(source, legacy).slice();
  if (legacy) convertLegacyBank(next);
  else {
    next[LEGACY_ENABLE] = 0xff;
    for (let i = 0; i < TIME_SETS; i++) {
      const { press, release } = timing(source, i);
      setLegacyCode(next, i, nearestLegacyCode(press, release));
    }
    enableBank(next, false); // Also clear the current-format marker in the reserved tail.
  }
  const sets = Array.from({ length: TIME_SETS }, (_, i) => {
    const from = timing(source, i, legacy);
    const to = timing(next, i, !legacy);
    return { from, to, changed: from.press !== to.press || from.release !== to.release, valid: validTiming(next, i, !legacy) };
  });
  return { next, sets, changes: sets.filter(s => s.changed).length, invalid: sets.filter(s => !s.valid).length };
}
