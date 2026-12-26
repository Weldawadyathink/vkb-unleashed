import { hasButtonExtension } from './block';
import { encoderMultipliers, encoderRoute, multiplierBase } from './encoder';
import { owners, physicalOf } from './physical';
import { extensionEntry, setBits } from './schema';

/** The whole profile shares these eight low 12-bit values. A copied
 * assignment can depend on them but must never overwrite them silently. */
export function multiplierUses(b: Uint8Array, first = 0, last = 127) {
  const uses = encoderMultipliers.map(() => [] as string[]);
  if (!hasButtonExtension(b)) return uses;
  const paired = owners(b);
  for (let i = first; i < Math.min(last, 127); i++) {
    if (paired[i] !== i || !(b[extensionEntry(i)] & 128) || physicalOf(b, i) !== 'encoder') continue;
    for (let n = 0; n < 3; n++) {
      const { active, slot } = encoderRoute(b, i, n);
      if (active && slot !== undefined) uses[slot].push('Line ' + (i + 1) + (n ? ' · modifier ' + n : ' · normal'));
    }
  }
  return uses;
}

export function multiplierWarnings(b: Uint8Array) {
  if (!hasButtonExtension(b)) return [];
  return multiplierUses(b).flatMap((uses, i) => uses.length && !encoderMultipliers[i].read(b) ?
    ['Encoder multiplier ' + (i + 1) + ' is unset. Check ' + uses.join(', ') + '.'] : []);
}

export function setMultiplierTable(b: Uint8Array, original: Uint8Array, values: number[]) {
  if (!hasButtonExtension(b) || !hasButtonExtension(original)) throw new Error('This profile lacks encoder extensions.');
  if (values.length !== encoderMultipliers.length) throw new Error('Expected eight multipliers.');
  const copy = b.slice();
  for (const [i, def] of encoderMultipliers.entries()) {
    const n = values[i];
    if (n === def.read(b)) continue;
    if (n === 0 && !def.read(original)) setBits(copy, multiplierBase + i * 2, 0, 12, 0);
    else def.write(copy, n);
  }
  b.set(copy.subarray(multiplierBase, multiplierBase + 16), multiplierBase);
}
