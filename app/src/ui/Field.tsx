import type { Editor } from '../App';
import { FieldDef, readField, writeField } from '../core/schema';
import { Numeric } from './shared';

/** One setting, rendered from its schema entry. Changing an unverified one asks first (see App). */
export function Field({ ed, base, def }: { ed: Editor; base: number; def: FieldDef }) {
  const value = readField(ed.block, base, def);
  const before = readField(ed.original, base, def);
  const set = (v: number) => ed.edit((b) => writeField(b, base, def, v), def.conf,
    def.kind === 'uint' || def.kind === 'tenths' ? base + '/' + def.key : undefined);
  const max = def.max ?? (1 << def.width) - 1 + (def.offset ?? 0);

  let control;
  if (def.kind === 'bool')
    control = <input type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked ? 1 : 0)} />;
  else if (def.kind === 'enum')
    control = (
      <select value={value} onChange={(e) => set(+e.target.value)}>
        {value >= def.options!.length && <option value={value}>Stored value {value}</option>}
        {def.options!.slice(0, 1 << def.width).map((o, i) => <option key={i} value={i}>{o}</option>)}
      </select>
    );
  else if (def.kind === 'tenths')
    control = <Numeric label={def.label} step={0.1} min={0} max={max / 10} value={value / 10} set={v => set(Math.round(v * 10))}/>;
  else
    control = <Numeric label={def.label} min={def.min ?? 0} max={max} value={value} set={set}/>;

  return (
    <label className={`field ${value !== before ? 'changed' : ''}`} title={def.hint}>
      <span>{def.label}{def.conf !== 'verified' && <em className="pill unsure" title="Read from the vendor tool's code; its effect has not been seen on a stick. Changing it asks you first.">unverified</em>}</span>
      {control}
    </label>
  );
}
