import { useMemo, useState } from 'react';
import { ngUnitEncoders } from '../core/v20UnitEncoders';
import { Issues, Modal, Notice, Toggle } from './shared';
import { Differences } from './V20Compare';

export function V20UnitEncoders({ data, close, apply }: {
  data: Uint8Array; close: () => void; apply: (next: Uint8Array) => void;
}) {
  const [selected, select] = useState<Set<number>>(new Set());
  const [review, show] = useState(false);
  const plan = useMemo(() => ngUnitEncoders(data, selected), [data, selected]);
  const { next, rows, changes, contacts, gaps, blockers } = plan;
  const available = rows.filter(r => !r.reason);
  const bindings = changes.length + ' starting number' + (changes.length === 1 ? '' : 's');
  const assignments = selected.size + ' new encoder' + (selected.size === 1 ? '' : 's');
  return <Modal title="Plan encoder contacts" wide onClose={close}>
    {review && next ? <>
      <Notice kind="warn">{bindings} in the shared controller record. {assignments} in this profile.
        Check all affected profiles before writing. Other contacts and virtual and logical mappings stay in place.</Notice>
      <Differences data={next} baseline={data}/>
    </> : <>
      <p>Number units in order. Each encoder reserves two physical contacts before its unit’s buttons, starting on an odd number.
        This plan uses <strong>{contacts} of 128 contacts</strong>.</p>
      {gaps.length > 0 && <p className="dim">Unused for alignment · {gaps.join(', ')}. These contacts keep their current settings.</p>}
      <Issues list={blockers}/>
      {next && <>
        <h3>Shared bindings</h3>
        {changes.length ? <div className="table-scroll"><table className="lines" aria-label="Proposed unit starts">
          <thead><tr><th>Unit</th><th>Resource</th><th>First</th></tr></thead>
          <tbody>{changes.map(c => <tr key={c.unit + c.resource}><td>{c.unit}</td>
            <td>{c.resource}</td><td>{c.from} → {c.to}</td></tr>)}</tbody>
        </table></div> : <p className="dim">Starting numbers already match.</p>}
        <h3>Physical encoders in this profile</h3>
        <p>Optional. Select a pair to replace two plain or unused contacts with a Virtual encoder.
          Its normal and shifted outputs start at the first contact’s number. Review other functions in Buttons.</p>
        {available.length > 1 && <div className="row">
          <button className="link" onClick={() => select(new Set(available.map(r => r.encoder)))}>Select available pairs</button>
          <button className="link" disabled={!selected.size} onClick={() => select(new Set())}>Clear</button>
        </div>}
        <div className="transfer-list">{rows.map(({ unit, encoder, first, reason }) =>
          <Toggle key={encoder} label={<span>Unit {unit} · Encoder {encoder} · Contacts {first}–{first + 1}
            {reason && <small>{reason}</small>}</span>} checked={selected.has(encoder)} disabled={!!reason} set={on => {
              const chosen = new Set(selected);
              if (on) chosen.add(encoder); else chosen.delete(encoder);
              select(chosen);
            }}/>)}</div>
        <small>{bindings} · {assignments}</small>
      </>}
    </>}
    <div className="actions">
      <button className="btn" onClick={() => review ? show(false) : close}>{review ? 'Change selection' : 'Cancel'}</button>
      {review && next ? <button className="btn primary" onClick={() => apply(next)}>Apply to draft</button> :
        <button className="btn primary" disabled={!next || (!changes.length && !selected.size)} onClick={() => show(true)}>Review bindings</button>}
    </div>
  </Modal>;
}
