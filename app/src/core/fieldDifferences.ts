import type { Setting } from './settings';

export interface FieldDifference { label: string; from: string; to: string }

export function fieldText(field: Setting, value: number) {
  return field.toggle ? value ? 'On' : 'Off' : field.choices?.[value] ?? String(value);
}

/** Always read each side with its own schema. Some fields disappear or a byte
 * changes meaning when a switch, encoder mode or axis pairing changes. */
export function fieldDifferences(before: Uint8Array, after: Uint8Array, left: Setting[], right = left) {
  const result: FieldDifference[] = [];
  const was = new Map(left.map(f => [f.label, f]));
  for (const field of right) {
    const old = was.get(field.label), current = field.read(after);
    if (old) {
      was.delete(field.label);
      const previous = old.read(before);
      if (previous === current) continue;
      result.push({ label: field.label, from: fieldText(old, previous), to: fieldText(field, current) });
    } else result.push({ label: field.label, from: '—', to: fieldText(field, current) });
  }
  for (const field of was.values()) result.push({ label: field.label, from: fieldText(field, field.read(before)), to: '—' });
  return result;
}
