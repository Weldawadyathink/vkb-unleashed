import { useEffect, useMemo, useState } from 'react';
import type { NgPair } from '../core/v20';
import { ngDifferences } from '../core/v20';
import { ngRestorePlan, type NgArea } from '../core/v20Areas';
import { canRestoreNg, type NgEntry } from '../core/v20Library';
import type { NgRead } from '../core/v20Usb';
import { hexId, Issues, Modal, Notice, Toggle } from './shared';
import { NG_RECORD } from '../core/block';
import { hex } from '../core/bytes';
import { ngNamedChanges } from '../core/v20Differences';
import { ngReviewIssues } from '../core/v20Review';
import { ChangedSettings } from './ChangedSettings';

export function Differences({ data, baseline, warnings = true }: { data: Uint8Array; baseline: Uint8Array; warnings?: boolean }) {
  const issues = useMemo(() => warnings ? ngReviewIssues(baseline, data) : [], [warnings, baseline, data]);
  const changes = useMemo(() => ngDifferences(data, baseline), [data, baseline]);
  const rows = useMemo(() => ngNamedChanges(baseline, data), [baseline, data]);
  const [count, setCount] = useState(50);
  if (!changes.length) return <p>Both records match byte for byte.</p>;
  return <>
    <Issues list={issues}/>
    {!!rows.length && <ChangedSettings rows={rows}/>}
    <p>{changes.length} changed byte{changes.length === 1 ? '' : 's'}. Addresses are relative to each record.</p>
    <div className="ng-changes">
      {changes.slice(0, count).map(i => <div key={i}><span>{i < NG_RECORD ? 'Controller' : 'Profile'}</span>
        <code>0x{hexId(i % NG_RECORD, 3)}</code><code>{hex([baseline[i]])} → {hex([data[i]])}</code></div>)}
    </div>
    {changes.length > count && <button className="btn" onClick={() => setCount(n => n + 50)}>Show 50 more</button>}
  </>;
}

export type Comparison = NgPair & { entry?: NgEntry };

export function RestoreV20({ source, comparison, draft, apply }: {
  source?: NgRead; comparison: Comparison; draft: Uint8Array; apply: (b: Uint8Array) => void;
}) {
  const [allowed, allow] = useState<Comparison>();
  const [active, show] = useState(false);
  const [selected, select] = useState<NgArea[]>([]);
  useEffect(() => {
    let current = true;
    if (source && comparison.entry)
      void canRestoreNg(comparison.entry, source).then(ok => { if (current && ok) allow(comparison); }).catch(() => {});
    return () => { current = false; };
  }, [comparison, source]);
  // The live branch uses the verified library bytes, never content from a
  // comparison file. A different comparison invalidates earlier approvals.
  const permitted = !source || (allowed === comparison && !source.attempted);
  const plan = useMemo(() => permitted ? ngRestorePlan(draft, source ? comparison.entry!.file : comparison.data, selected) : undefined,
    [draft, source, comparison, selected, permitted]);
  if (!plan) return <p className="dim">{source?.attempted ? 'Read the controller again to restore a saved copy.' :
    'Compare only. A device draft can restore local copies saved from the same controller, firmware and slot.'}</p>;
  if (!plan.available.length) return null;
  return <>
    <div className="row">
      <button className="btn" onClick={() => { select([]); show(true); }}>Restore sections</button>
      <small>Preview selected settings from {comparison.name}.</small>
    </div>
    {active && <Modal title="Restore V20 sections" wide onClose={() => show(false)}>
      <p>Choose settings from <b>{comparison.name}</b> to replace in your current draft. This step sends nothing to USB. Undo restores your previous draft.</p>
      <div className="part-list">
        {plan.available.map(({ area, bytes }) => <Toggle key={area} label={area + ' · ' + bytes + ' B'} checked={selected.includes(area)}
          set={on => select(on ? [...selected, area] : selected.filter(v => v !== area))}/>)}
      </div>
      {!!plan.preserved && <Notice>Protected bits differ in {plan.preserved} {plan.preserved === 1 ? 'byte' : 'bytes'}. Those bits will stay as they are in your current draft.</Notice>}
      {selected.some(area => area === 'Controller settings' || area === 'Unit bindings' || area === 'Shared lighting' || area === 'External modules') &&
        <Notice kind="warn">These sections are shared across profiles. Check every connected module and USB setting.</Notice>}
      {plan.issue && <Notice kind="warn">{plan.issue}</Notice>}
      {!!plan.changed && <Differences baseline={draft} data={plan.next}/>}
      <div className="actions">
        <button className="btn" onClick={() => show(false)}>Cancel</button>
        <button className="btn primary" disabled={!plan.changed || !!plan.issue} onClick={() => {
          if (!plan.changed || plan.issue) return;
          apply(plan.next);
          show(false);
        }}>Apply to draft</button>
      </div>
    </Modal>}
  </>;
}
