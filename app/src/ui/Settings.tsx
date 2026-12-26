import type { Editor } from '../App';
import { supportedValue, type Setting } from '../core/settings';
import { Numeric } from './shared';

type Editable = Pick<Editor, 'block' | 'original' | 'edit'>;

export function SettingRow({ ed, def, disabled }: { ed: Editable; def: Setting; disabled?: boolean }) {
  const n = def.read(ed.block), before = def.read(ed.original);
  const unknown = !supportedValue(def, n);
  // A blur or Enter already represents a whole edit. Only merge successive
  // keystrokes for fields that update the draft as the user types.
  const set = (next: number) => ed.edit(b => def.write(b, next), def.conf ?? 'static',
    !def.choices && !def.toggle && !def.commitOnBlur ? 'setting/' + (def.key ?? def.label) : undefined);
  return <label className={'field ' + (n === before ? '' : 'changed')} title={def.hint}>
    <span>{def.label}{def.hint && <small>{def.hint}</small>}
      {unknown && <small className="stored-warning">{def.choices ? 'Outside the listed choices.' : 'Outside the editable range.'} Kept until changed.</small>}
    </span>
    {def.toggle ? <input type="checkbox" disabled={disabled} checked={!!n} aria-label={def.label} onChange={e => set(+e.target.checked)}/> :
      def.choices ? <select value={n} disabled={disabled} aria-label={def.label} onChange={e => set(+e.target.value)}>
        {!Object.hasOwn(def.choices, n) && <option value={n} disabled>Stored value {n}</option>}
        {Object.entries(def.choices).map(([v, s]) => <option key={v} value={v}>{s}</option>)}
      </select> : <Numeric disabled={disabled} value={n} set={set} commitOnBlur={def.commitOnBlur} min={def.min} max={def.max} step={def.step} label={def.label}/>}
  </label>;
}

export function Settings({ ed, fields, disabled }: { ed: Editable; fields: Setting[]; disabled?: boolean }) {
  return <div className="setting-fields">{fields.map((def, i) =>
    <SettingRow key={def.label + (def.key ?? i)} ed={ed} def={def} disabled={disabled}/>)}</div>;
}

export function Sections({ names, selected, select, label, disabled }: { disabled?: boolean; names: readonly string[]; selected: number; select: (i: number) => void; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{names.map((name, i) =>
    <button key={name} type="button" disabled={disabled} className={i === selected ? 'on' : ''} aria-pressed={i === selected} onClick={() => select(i)}>{name}</button>)}</div>;
}

export function SettingGroup({ ed, fields, title, caption }: { ed: Editable; fields: Setting[]; title: string; caption?: string }) {
  return <section className="panel">
    <h3>{title}</h3>
    {caption && <p className="dim">{caption}</p>}
    <Settings ed={ed} fields={fields}/>
  </section>;
}
