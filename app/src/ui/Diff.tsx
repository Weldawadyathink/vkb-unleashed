import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { detentLayout, type Throttle } from '../core/detents';
import { changesByArea } from '../core/draft';
import { profileDifferences } from '../core/profileDifferences';
import { changedAssignments } from '../core/review';
import type { Session } from '../session';
import { ChangedSettings } from './ChangedSettings';
import { hexId } from './shared';

type Bytes = ReturnType<typeof changesByArea>[number];
type Props = { layout?: Throttle; before: Uint8Array; after: Uint8Array; session?: Pick<Session, 'productId' | 'name' | 'offlineDetents'> };

// Large imports can change thousands of bytes. Mount address cells only while open.
function ByteGroup({ before, after, group }: Props & { group: Bytes }) {
  const [open, show] = useState(false);
  return <details onToggle={event => show(event.currentTarget.open)}>
    <summary>{group.name} <code>{group.offsets.length} B</code></summary>
    {open && <div className="diff-grid">
      {group.offsets.map(i => <span key={i}><code>0x{hexId(i, 3)}</code> {hexId(before[i], 2)} <ArrowRight size={13}/> <b>{hexId(after[i], 2)}</b></span>)}
    </div>}
  </details>;
}

export function Diff({ before, after, session, layout }: Props) {
  const family = layout ?? session?.offlineDetents ?? detentLayout(session?.productId, session?.name);
  const groups = useMemo(() => changesByArea(before, after), [before, after]);
  const rows = useMemo(() => [
    ...changedAssignments(before, after).map(({ n, from, to }) => ({ area: 'Line ' + n, label: 'Button assignment', from, to })),
    ...profileDifferences(before, after, family),
  ], [before, after, family]);
  if (!groups.length) return null;
  return <div className="diff-list">
    {!!rows.length && <ChangedSettings rows={rows}/>}
    <p className="dim">Changed bytes by section{!rows.length && ' · No named settings available'}</p>
    {groups.map(group => <ByteGroup key={group.start} before={before} after={after} group={group}/>)}
  </div>;
}
