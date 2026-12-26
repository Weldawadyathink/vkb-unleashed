import { useMemo, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { firmwareText } from '../core/block';
import { throttleFamily } from '../core/detents';
import { planRebuild, rebuildGroups, rebuildRefusal, type RebuildGroup } from '../core/rebuild';
import { reviewIssues } from '../core/review';
import type { Session } from '../session';
import { Diff } from './Diff';
import type { LoadProfile } from './Profiles';
import { Issues, Notice, Toggle } from './shared';

type Props = {
  session: Session; current: Uint8Array; incoming: { name: string; block: Uint8Array }; load: LoadProfile; cancel: () => void;
};

export function RebuildOffer(props: Props) {
  const [open, show] = useState(false);
  const reason = rebuildRefusal(props.current, props.incoming.block);
  if (open && !reason) return <Rebuild {...props} cancel={() => show(false)}/>;
  return <>
    <Notice kind="warn">This profile is for firmware {firmwareText(props.incoming.block)}. The current draft uses {firmwareText(props.current)}.
      You can open the file separately from the start screen.</Notice>
    <p>{reason ? 'Cannot rebuild settings. ' + reason : 'You can rebuild compatible settings individually on firmware ' +
      firmwareText(props.current) + '. The current draft keeps its calibration, identity and hardware setup.'}</p>
    <div className="actions">
      <button className="btn" onClick={props.cancel}>Back</button>
      {!reason && <button className="btn primary" onClick={() => show(true)}>Rebuild settings <ArrowRight/></button>}
    </div>
  </>;
}

function Rebuild({ session, current, incoming, load, cancel }: Props) {
  const plan = useMemo(() => planRebuild(current, incoming.block), [current, incoming.block]);
  const [selected, select] = useState<Set<number>>(new Set());
  const [review, showReview] = useState(false);
  const next = useMemo(() => review ? plan.apply(selected) : null, [review, selected, plan]);
  const keys = plan.changes.some((c, i) => c.group === 'keys' && selected.has(i));
  const change = (ids: number[], on: boolean) => {
    const copy = new Set(selected);
    for (const i of ids) if (on) copy.add(i); else copy.delete(i);
    select(copy);
  };
  return <>
    <h3>{review ? 'Review rebuild' : 'Rebuild settings'} · {firmwareText(incoming.block)} <ArrowRight size={15}/> {firmwareText(current)}</h3>
    {next ? <>
      <p>{selected.size} selected. The current draft keeps its firmware, calibration, identity, modules and USB settings.
        Loading adds one undo step. It does not write to the controller.</p>
      <Issues list={reviewIssues(current, next, throttleFamily(session.productId, session.name))}/>
      <Diff session={session} before={current} after={next}/>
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
    <div className="actions">
      <button className="btn" onClick={() => next ? showReview(false) : cancel()}>{next ? 'Change selection' : 'Back'}</button>
      {next ? <button className="btn primary" onClick={() => load('Rebuilt from ' + incoming.name, next)}><Check/>Load into editor</button> :
        <button className="btn primary" disabled={!selected.size} onClick={() => showReview(true)}>Review rebuild ({selected.size})<ArrowRight/></button>}
    </div>
  </>;
}
