import type { Editor } from '../App';
import type { Setting } from '../core/settings';
import { Numeric } from './shared';

export function SettingRow({ ed, def, disabled }: { ed: Editor; def: Setting; disabled?: boolean }) {
  const n = def.read(ed.block), before = def.read(ed.original);
  const set = (next: number) => ed.edit(b => def.write(b, next), def.conf ?? 'static',
    !def.choices && !def.toggle ? 'setting/' + (def.key ?? def.label) : undefined);
  return <label className={'field ' + (n === before ? '' : 'changed')} title={def.hint}>
    <span>{def.label}{def.hint && <small>{def.hint}</small>}</span>
    {def.toggle ? <input type="checkbox" disabled={disabled} checked={!!n} aria-label={def.label} onChange={e => set(+e.target.checked)}/> :
      def.choices ? <select value={n} disabled={disabled} aria-label={def.label} onChange={e => set(+e.target.value)}>
        {!Object.hasOwn(def.choices, n) && <option value={n}>Stored value {n}</option>}
        {Object.entries(def.choices).map(([v, s]) => <option key={v} value={v}>{s}</option>)}
      </select> : <Numeric disabled={disabled} value={n} set={set} min={def.min} max={def.max} step={def.step} label={def.label}/>}
  </label>;
}

export function Settings({ ed, fields, disabled }: { ed: Editor; fields: Setting[]; disabled?: boolean }) {
  return <div className="setting-fields">{fields.map((def, i) =>
    <SettingRow key={def.label + (def.key ?? i)} ed={ed} def={def} disabled={disabled}/>)}</div>;
}
