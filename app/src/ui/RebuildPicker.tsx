import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { rebuildGroups, type RebuildGroup, type RebuildPlan } from '../core/rebuild';
import { messageOf, Notice, Toggle } from './shared';

export function RebuildPicker({ plan, title, compare, apply, cancel }: {
  plan: RebuildPlan; title: ReactNode; compare: (next: Uint8Array) => ReactNode;
  apply: (next: Uint8Array) => void; cancel: () => void;
}) {
  const [selected, select] = useState<Set<number>>(new Set());
  const [next, preview] = useState<Uint8Array>();
  const [error, warn] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    // A selection list can be taller than the next step. Return keyboard
    // focus to the step title and keep the source and warnings in view.
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest('dialog')?.scrollTo(0, 0);
  }, [next]);
  const review = () => {
    try { preview(plan.apply(selected)); warn(''); }
    catch (e) { warn(messageOf(e)); }
  };
  const keys = plan.changes.some((c, i) => c.group === 'keys' && selected.has(i));
  const change = (ids: number[], on: boolean) => {
    const copy = new Set(selected);
    for (const i of ids) if (on) copy.add(i); else copy.delete(i);
    select(copy); warn('');
  };
  return <>
    <h3 ref={heading} tabIndex={-1}>{next ? 'Review rebuild' : 'Rebuild settings'} · {title}</h3>
    {next ? <>
      <p>{selected.size} selected. The current draft keeps its firmware, calibration, identity, modules and USB settings.
        Loading adds one undo step. It does not write to the controller.</p>
      {compare(next)}
    </> : <>
      {plan.changes.length ? <p>Choose which differences to carry over. Expand a group to pick individual settings.
        The current draft keeps its calibration and hardware setup.</p> :
        <Notice>No compatible settings differ.</Notice>}
      <div className="rebuild-list">{(Object.keys(rebuildGroups) as RebuildGroup[]).map(group => {
        const ids = plan.changes.flatMap((c, i) => c.group === group ? [i] : []);
        if (!ids.length) return null;
        const count = ids.filter(i => selected.has(i)).length;
        const all = count === ids.length, label = rebuildGroups[group];
        return <div className="rebuild-group" key={group}>
          <details>
            <summary>{label} <small>{count} / {ids.length}</small></summary>
            {ids.map(i => {
              const { label, from, to } = plan.changes[i];
              return <Toggle key={i} checked={selected.has(i)} set={v => change([i], v)}
                label={<span><strong>{label}</strong><small>{from} → {to}</small></span>}/>;
            })}
          </details>
          <button className="link" aria-label={(all ? 'Clear ' : 'Select ') + label} onClick={() => change(ids, !all)}>
            {all ? 'Clear' : 'Select all'}</button>
        </div>;
      })}</div>
      {plan.skipped.length > 0 && <details className="rebuild-skips"><summary>Skipped settings ({plan.skipped.length})</summary>
        <ul>{plan.skipped.map((reason, i) => <li key={i}>{reason}</li>)}</ul>
      </details>}
      <p className="dim">Check physical button functions, macros, logic, lighting and detents separately. These stay in the current draft.</p>
    </>}
    {keys && <Notice kind="warn">Check each shortcut before writing. Keyboard actions can control other applications.</Notice>}
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="actions">
      <button className="btn" onClick={() => next ? preview(undefined) : cancel()}>{next ? 'Change selection' : 'Back'}</button>
      {next ? <button className="btn primary" onClick={() => apply(next)}><Check/>Load into editor</button> :
        <button className="btn primary" disabled={!selected.size} onClick={review}>Review rebuild ({selected.size})<ArrowRight/></button>}
    </div>
  </>;
}
