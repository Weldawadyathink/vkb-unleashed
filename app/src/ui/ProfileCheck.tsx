import { useMemo, useState } from 'react';
import { BLOCK_SIZE, firmwareText, formatName, NG_PAIR } from '../core/block';
import type { DetentLayout } from '../core/detents';
import { checkProfile, type CheckTarget } from '../core/profileCheck';
import { download } from '../session';
import { Modal, Toggle } from './shared';
import './profileCheck.css';

export type CheckProps = {
  selected: Uint8Array;
  original: Uint8Array;
  layout?: DetentLayout;
  open: (target: CheckTarget) => void;
};

const pageSize = 25;
export default function ProfileCheck({ selected, original, layout, open, close }: CheckProps & { close: () => void }) {
  const findings = useMemo(() => checkProfile(selected, original, layout), [selected, original, layout]);
  const [view, choose] = useState('all'), [onlyNew, restrict] = useState(false);
  const [query, search] = useState(''), [limit, reveal] = useState(pageSize);
  const draft = original !== selected;
  const format = selected.length === NG_PAIR ? 'V20' : formatName(selected.length);
  const firmware = firmwareText(selected);
  const added = findings.filter(item => item.added).length;
  const conflicts = findings.filter(item => item.kind === 'conflict').length;
  const term = query.trim().toLowerCase();
  const visible = findings.filter(item => (!onlyNew || item.added) && (view === 'all' || item.kind === view) &&
    (item.area + ' ' + item.message).toLowerCase().includes(term));
  const save = () => {
    const data = { format, firmware, draft, findings: visible.map(({ kind, area, message, added }) => ({ kind, area, message, added })) };
    download('vkb-profile-check' + (draft ? '-draft' : '') + '.json', new TextEncoder().encode(JSON.stringify(data, null, 2)), 'application/json');
  };
  return <Modal title="Profile check" wide onClose={close}>
    <div className="profile-check stack">
      <div>
        <h3>{format} · {firmware} · {draft ? 'Draft' : 'Original'}</h3>
        <p>Check conflicting settings together. Unlisted values may work on other firmware and stay intact until changed.</p>
        <p className="small dim">Offline check of known settings. It cannot verify wiring or confirm a safe write.</p>
        {selected.length === BLOCK_SIZE && (!layout || layout === 'unconfirmed') &&
          <p className="small dim">Detents skipped. The throttle layout is unconfirmed.</p>}
      </div>
      {findings.length > 0 ? <>
        <div className="row">
          <div role="group" aria-label="Finding type" className="seg">
            {([['all', 'All', findings.length], ['conflict', 'Conflicts', conflicts], ['stored', 'Stored values', findings.length - conflicts]] as const)
              .map(([id, name, count]) => <button key={id} className={view === id ? 'on' : ''} aria-pressed={view === id}
                onClick={() => { choose(id); reveal(pageSize); }}>{name} {count}</button>)}
          </div>
          {draft && <Toggle label={'Only new (' + added + ')'} checked={onlyNew} set={n => { restrict(n); reveal(pageSize); }}/>}
        </div>
        <label className="field"><span>Find in results</span><input type="search" value={query}
          onChange={e => { search(e.target.value); reveal(pageSize); }} placeholder="Button, hat, sensor…"/></label>
        <div className="spread">
          <span role="status">{visible.length ? 'Showing ' + Math.min(limit, visible.length) + ' of ' + visible.length : 'No matching findings.'}</span>
          <button className="btn" onClick={save} disabled={!visible.length}>Export filtered JSON</button>
        </div>
        {!!visible.length && <ul aria-label="Profile findings">
          {visible.slice(0, limit).map(({ area, added, kind, message, target }, i) =>
            <li key={i} className="spread">
              <div>
                <strong>{kind === 'conflict' ? 'Conflict' : area}</strong>
                {draft && <small className={added ? 'edited-mark' : 'dim'}>{added ? 'New' : 'Existing'}</small>}
                <p>{message}</p>
              </div>
              {target && <button className="btn" aria-label={'Inspect ' + area} onClick={() => { close(); open(target); }}>Inspect</button>}
            </li>)}
        </ul>}
        {visible.length > limit && <button className="btn" onClick={() => reveal(limit + pageSize)}>Show more findings</button>}
      </> : <p className="panel" role="status">No issues found in the settings checked.</p>}
      <div className="spread">
        <span className="dim small">Inspect opens the editor with any unsaved changes.</span>
        <button className="btn" onClick={close}>Done</button>
      </div>
    </div>
  </Modal>;
}
