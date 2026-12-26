import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { firmwareText } from '../core/block';
import { detentLayout } from '../core/detents';
import { planRebuild, rebuildRefusal } from '../core/rebuild';
import { reviewIssues } from '../core/review';
import type { Session } from '../session';
import { Diff } from './Diff';
import type { LoadProfile } from './Profiles';
import { RebuildPicker } from './RebuildPicker';
import { Issues, Notice } from './shared';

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
  return <RebuildPicker plan={plan} cancel={cancel}
    title={<>{firmwareText(incoming.block)} <ArrowRight size={15}/> {firmwareText(current)}</>}
    apply={next => load('Rebuilt from ' + incoming.name, next)}
    compare={next => <>
      <Issues list={reviewIssues(current, next, session.offlineDetents ?? detentLayout(session.productId, session.name))}/>
      <Diff session={session} before={current} after={next}/>
    </>}/>;
}
