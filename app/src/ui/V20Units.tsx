import { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Editor } from '../App';
import { hex } from '../core/bytes';
import { unitTypes, type Unit } from '../core/commands';
import { ngAllocation, ngUnitAddress, ngUnitFields } from '../core/v20Units';
import { V20UnitEncoders } from './V20UnitEncoders';
import { V20Inventory } from './V20Inventory';
import { SettingRow, Settings } from './Settings';
import { Issues, Modal } from './shared';

type Editable = Pick<Editor, 'block' | 'original' | 'edit'>;
const abbreviations = ['—', 'Gen', 'Pot', 'Enc', 'SW8', 'Btn', 'Tgl', 'LED', '7S'];

export function V20Units({ ed, inventory, initial = 0 }: { initial?: number; ed: Editable; inventory?: readonly Unit[] }) {
  const [index, select] = useState(initial);
  const [review, show] = useState(false);
  const [encoders, planEncoders] = useState(false);
  const data = ed.block;
  const plan = useMemo(() => ngAllocation(data), [data]);
  const { units, warnings, blockers, totals, changes, next } = plan;
  const current = units[index], at = ngUnitAddress(index);
  const fields = ngUnitFields(index);
  const changed = (i: number) => {
    const start = ngUnitAddress(i);
    return data.subarray(start, start + 8).some((value, k) => value !== ed.original[start + k]);
  };
  const known = !!unitTypes[current.type];
  const active = units.filter(u => u.type);
  return <div className="cols">
    <div>
      {inventory && <V20Inventory data={data} inventory={inventory} apply={next => ed.edit(b => b.set(next), 'static')}/>}
      <section className="panel">
        <div className="spread"><h2>Controller units</h2><small>{active.length} / 24 in use</small></div>
        <p className="dim">Select a cell in the 3 × 8 frame. These settings belong to the controller record and can affect every profile.</p>
        <div className="unit-grid" role="group" aria-label="Unit positions">
          {units.map(({ unit, name, type }, i) =>
            <button type="button" key={unit} aria-label={'Unit ' + unit + ' · ' + name} title={name}
              className={type ? 'used' : ''} aria-pressed={i === index} onClick={() => select(i)}>
              <small>{unit}{changed(i) && '*'}</small>{abbreviations[type] ?? '?'}
            </button>)}
        </div>
        <p className="dim">{totals.axes} / 32 axes · {totals.buttons} / 128 buttons · {totals.encoders} / 32 encoders</p>
        <Issues list={[...blockers, ...warnings]}/>
        {active.length > 0 && <>
          <div className="row"><button className="btn" disabled={!next || !changes.length} onClick={() => show(true)}>Review sequential bindings</button>
            {totals.encoders > 0 && <button className="btn" onClick={() => planEncoders(true)}>Plan encoder contacts</button>}
          </div>
          <div className="table-scroll"><table className="lines">
            <thead><tr><th>Unit</th><th>Current bindings</th></tr></thead>
            <tbody>{active.map(u => <tr key={u.unit}>
              <td><button className="link" onClick={() => select(u.unit - 1)}>{u.unit} · {u.name}</button></td>
              <td>{u.ranges.join(', ') || '—'}</td>
            </tr>)}</tbody>
          </table></div>
        </>}
      </section>
    </div>
    <div>
      <section className="panel" key={index}>
        <div className="spread">
          <h2>Unit {current.unit}</h2>
          <button className="btn" disabled={!changed(index)} onClick={() =>
            ed.edit(b => b.set(ed.original.subarray(at, at + 8), at), 'static')}><RotateCcw/>Reset unit</button>
        </div>
        <p><code>{hex(data.subarray(at, at + 8))}</code></p>
        <SettingRow ed={ed} def={fields.type} disabled={!known}/>
        {!known ? <p className="dim">Unknown unit type. All eight bytes are preserved.</p> : !current.type ?
          <p className="dim">Choose a type to assign counts and binding ranges. Selecting None preserves other fields.</p> : <>
            <h3>Resources</h3>
            <p className="dim">Match the counts to the hardware. Changing the type keeps the current bindings.</p>
            {([[fields.axes, fields.axis], [fields.buttons, fields.button], [fields.encoders, fields.encoder]] as const)
              .map(([count, start]) => <div key={count.label} className="setting-fields">
                <SettingRow ed={ed} def={count}/><SettingRow ed={ed} def={start} disabled={!count.read(data)}/>
              </div>)}
            <h3>Size and display</h3>
            <Settings ed={ed} fields={[fields.width, fields.height, fields.screen]}/>
            {[1, 2].includes(fields.screen.read(data)) && <SettingRow ed={ed} def={fields.image}/>}
          </>}
      </section>
    </div>
    {encoders && <V20UnitEncoders data={data} close={() => planEncoders(false)}
      apply={b => { ed.edit(draft => draft.set(b), 'static'); planEncoders(false); }}/>}
    {review && next && <Modal title="Review sequential bindings" onClose={() => show(false)}>
      <p>Number axes, buttons and encoders independently, starting at 1 in unit order. Existing profile assignments keep their numbers. Check the affected inputs after renumbering.</p>
      <div className="table-scroll"><table className="lines">
        <thead><tr><th>Unit</th><th>Resource</th><th>Count</th><th>First</th></tr></thead>
        <tbody>{changes.map(c => <tr key={c.unit + c.resource}><td>{c.unit}</td>
          <td>{c.resource}</td><td>{c.count}</td><td>{c.from} → {c.to}</td></tr>)}</tbody>
      </table></div>
      <div className="actions"><button className="btn" onClick={() => show(false)}>Cancel</button>
        <button className="btn primary" onClick={() => { ed.edit(b => b.set(next), 'static'); show(false); }}>Apply to draft</button></div>
    </Modal>}
  </div>;
}
