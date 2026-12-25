import { expect } from 'vitest';
import type { Setting } from './settings';

export function field(defs: Setting[], name: string) {
  const found = defs.find(f => f.label === name);
  if (!found) throw new Error('Missing field ' + name);
  return found;
}

export function checkValues(b: Uint8Array, defs: Setting[]) {
  for (const def of defs) {
    const choices = def.choices ? Object.keys(def.choices).map(Number) : [def.min ?? 0, def.max ?? 1];
    for (const n of choices) {
      const copy = b.slice();
      def.write(copy, n);
      expect(def.read(copy), def.label).toBe(n);
    }
    expect(() => def.write(b, NaN)).toThrow();
    expect(() => def.write(b, Infinity)).toThrow();
  }
}
