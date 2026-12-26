import { useMemo } from 'react';
import type { Editor } from '../App';
import { syncContacts } from '../core/syncContacts';
import { Notice } from './shared';

export function SyncMembers({ ed, index, select }: {
  ed: Pick<Editor, 'block' | 'edit'>; index: number; select: (i: number) => void;
}) {
  const { at, sync, latch, toggles, latches } = useMemo(() => syncContacts(ed.block, index), [ed.block, index]);
  return <div className="radio-members" role="group" aria-label="Synchronize contacts">
    {!sync && !latch && <>
      <Notice kind="warn">Set mode needs alternate latches. This file has the option switched off.</Notice>
      <button className="btn" onClick={() => ed.edit(b => { b[at] |= 2; }, 'static')}>Enable alternate latches</button>
    </>}
    {sync && (ed.block[at] & 1) !== 0 && <p className="dim">Only toggles switched on at the time send a pulse.</p>}
    {latch && <p className="dim">Latches need both Pulse and Start on. {sync
      ? 'All includes latches with Reset set off.'
      : 'Set mode sends latch pulses. Check which sets your firmware uses in the Tester.'}</p>}
    {toggles.length + latches.length ? <div className="row">
      {toggles.map(i => <button key={i} className="btn" onClick={() => select(i)}>Line {i + 1} · Toggle</button>)}
      {latches.map(i => <button key={i} className="btn" onClick={() => select(i)}>Line {i + 1} · Latch</button>)}
    </div> : (sync || latch) && <p className="dim">No toggle or latch contacts match these settings.</p>}
  </div>;
}
