import { useMemo, useState } from 'react';
import { unitTypes, type Unit } from '../core/commands';
import { ngInventoryPlan } from '../core/v20Units';
import { Issues, Modal, Notice, Toggle } from './shared';
import { Differences } from './V20Compare';

function describe(unit: Pick<Unit, 'type' | 'axes' | 'buttons' | 'encoders'>) {
  if (!unit.type) return 'Empty';
  return <>{unitTypes[unit.type] ?? 'Type ' + unit.type}
    <small>Axes {unit.axes} · Buttons {unit.buttons} · Encoders {unit.encoders}</small></>;
}

export function V20Inventory({ data, inventory, apply }: {
  data: Uint8Array; inventory: readonly Unit[]; apply: (next: Uint8Array) => void;
}) {
  const [active, show] = useState(false);
  const [selection, select] = useState<Set<number>>(new Set());
  const [review, preview] = useState(false);
  const plan = useMemo(() => ngInventoryPlan(data, inventory, active ? selection : new Set()), [data, inventory, active, selection]);
  const { rows, warnings, blockers, next } = plan;
  const available = rows.filter(r => !r.reason).map(r => r.index);
  return <section className="panel">
    <h2>USB unit inventory</h2>
    <p className="dim">{inventory.length} reported during the last read. {available.length} can update this draft.
      The inventory is a snapshot. Read the controller again if the hardware changes.</p>
    {rows.length > 0 && <div className="row">
      <button className="btn" onClick={() => { select(new Set()); preview(false); show(true); }}>Compare inventory</button>
    </div>}
    {active && <Modal title="Compare unit inventory" wide onClose={() => show(false)}>
      {review && next ? <>
        <Notice kind="warn">The selected types and counts belong to the shared controller record.
          Check existing assignments in every slot before writing. This change keeps the current starting numbers.</Notice>
        <Issues list={warnings}/>
        <Differences data={next} baseline={data} warnings={false}/>
      </> : <>
        <p>Choose which unit types and counts to copy from the USB read. Bindings, display settings and missing units stay in place.</p>
        <div className="row">
          <button className="link" disabled={!available.length} onClick={() => select(new Set(available))}>Select all changes</button>
          <button className="link" disabled={!selection.size} onClick={() => select(new Set())}>Clear</button>
        </div>
        <div className="table-scroll"><table className="lines unit-inventory" aria-label="Stored and detected units">
          <thead><tr><th>Unit</th><th>In draft</th><th>USB read</th></tr></thead>
          <tbody>{rows.map(({ index, current, reported, reason }) =>
            <tr key={index}><td>{reason ? 'Unit ' + (index + 1) : <Toggle label={'Unit ' + (index + 1)} checked={selection.has(index)} set={v => {
              const copy = new Set(selection);
              if (v) copy.add(index); else copy.delete(index);
              select(copy);
            }}/>}</td>
            <td data-label="In draft">{describe(current)}</td>
            <td data-label="USB read">{reported && describe(reported)}{reason && <small>{reason}</small>}</td></tr>)}</tbody>
        </table></div>
        <Issues list={blockers}/>
      </>}
      <div className="actions">
        <button className="btn" onClick={() => review ? preview(false) : show(false)}>{review ? 'Change selection' : 'Cancel'}</button>
        {review && next ? <button className="btn primary" onClick={() => { show(false); apply(next); }}>Apply to draft</button> :
          <button className="btn primary" disabled={!next || !selection.size} onClick={() => preview(true)}>Review units ({selection.size})</button>}
      </div>
    </Modal>}
  </section>;
}
