import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { throttleFamily } from '../core/detents';
import { changesByArea } from '../core/draft';
import { profileDifferences, type ProfileDifference } from '../core/profileDifferences';
import { changedAssignments } from '../core/review';
import type { Session } from '../session';
import { hexId } from './shared';

type Bytes = ReturnType<typeof changesByArea>[number];
type Props = { before: Uint8Array; after: Uint8Array; session?: Pick<Session, 'productId' | 'name'> };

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

const pageSize = 40;
function Fields({ rows }: { rows: ProfileDifference[] }) {
  const [query, search] = useState('');
  const [count, setCount] = useState(pageSize);
  const searchable = rows.length > 10;
  const needle = searchable ? query.trim().toLowerCase() : '';
  const selected = needle ? rows.filter(r => [r.area, r.label, r.from, r.to].join(' ').toLowerCase().includes(needle)) : rows;
  return <div className="named-changes">
    {searchable && <div className="spread">
      <input type="search" className="search" aria-label="Filter changed settings" placeholder="Filter changed settings" value={query}
        onChange={e => { search(e.target.value); setCount(pageSize); }}/>
      <small>{selected.length} of {rows.length} settings</small>
    </div>}
    {!selected.length ? <p className="dim">No matching settings.</p> :
      <table className="lines" aria-label="Changed settings">
        <thead><tr><th>Setting</th><th>Before</th><th>After</th></tr></thead>
        <tbody>{selected.slice(0, count).map(({ area, label, from, to }, i) => <tr key={i}>
          <td><small>{area}</small>{label}</td><td>{from}</td><td>{to}</td>
        </tr>)}</tbody>
      </table>}
    {selected.length > count && <button className="link" onClick={() => setCount(count + pageSize)}>
      Show {Math.min(pageSize, selected.length - count)} more settings</button>}
  </div>;
}

export function Diff({ before, after, session }: Props) {
  const family = throttleFamily(session?.productId, session?.name);
  const groups = useMemo(() => changesByArea(before, after), [before, after]);
  const rows = useMemo(() => [
    ...changedAssignments(before, after).map(({ n, from, to }) => ({ area: 'Line ' + n, label: 'Button assignment', from, to })),
    ...profileDifferences(before, after, family),
  ], [before, after, family]);
  if (!groups.length) return null;
  return <div className="diff-list">
    {!!rows.length && <Fields rows={rows}/>}
    <p className="dim">Changed bytes by section{!rows.length && ' · No named settings available'}</p>
    {groups.map(group => <ByteGroup key={group.start} before={before} after={after} group={group}/>)}
  </div>;
}
