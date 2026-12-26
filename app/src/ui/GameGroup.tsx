import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Pause, Play } from 'lucide-react';
import { ruleName } from '../core/games';
import { getProfile, type Profile } from '../core/library';
import { gameGroupIssue, startGameGroup, type GameMember } from '../gameDetection';
import { messageOf, Modal, Notice, Toggle } from './shared';
import type { OpenWorkspace } from './WorkspaceList';

type Member = OpenWorkspace & GameMember;

export function GameGroup({ entries, close }: { entries: OpenWorkspace[]; close: () => void }) {
  const members = entries.filter((entry): entry is Member => !!entry.games);
  const [selected, select] = useState<number[]>([]);
  const [profiles, load] = useState<Map<string, Profile>>();
  const [error, warn] = useState('');
  const [status, progress] = useState('');
  const pending = useRef(false);
  const latest = useRef(members);
  latest.current = members;
  const ids = JSON.stringify([...new Set(members.flatMap(m => m.games.rules.flatMap(r =>
    r.enabled && r.slot === undefined ? [r.profile] : [])))].sort());
  useEffect(() => {
    let active = true;
    const idsToLoad: string[] = JSON.parse(ids);
    load(undefined);
    Promise.all(idsToLoad.map(id => getProfile(id).catch(() => undefined))).then(result => {
      if (active) load(new Map(result.flatMap(p => p ? [[p.id, p]] : [])));
    });
    return () => { active = false; };
  }, [ids]);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (pending.current) { event.preventDefault(); event.returnValue = true; }
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, []);

  function issue(member: Member) {
    const problem = gameGroupIssue(member);
    if (problem) return problem;
    if (!profiles) return 'Checking the library…';
    for (const rule of member.games.rules) {
      if (!rule.enabled || rule.slot !== undefined) continue;
      if (profiles.get(rule.profile)?.updated !== rule.version) return 'Edit the missing or changed library profile first.';
    }
    return '';
  }
  const available = members.filter(m => !issue(m));
  const chosen = members.filter(m => selected.includes(m.id));
  const rules = chosen.flatMap(m => m.games.rules.filter(r => r.enabled));
  const writes = rules.some(r => r.slot === undefined && r.automatic);
  const slots = rules.some(r => r.slot !== undefined);
  const armed = members.filter(m => m.armed);
  const disabled = !!status || !chosen.length || chosen.length !== selected.length || chosen.some(issue);
  const start = async () => {
    if (disabled || pending.current) return;
    pending.current = true;
    progress('Checking controllers…');
    warn('');
    try {
      await startGameGroup(chosen, progress, m => latest.current.find(item => item.id === m.id)?.games === m.games);
      close();
    } catch (e) { warn(messageOf(e) + ' No new watchers started.'); }
    finally { pending.current = false; progress(''); }
  };
  const all = available.length && available.every(m => selected.includes(m.id));
  return <Modal title="Game detection" wide locked={!!status} onClose={close}>
    <div className="spread">
      <p className="dim">Select controllers for this session. Each uses its own rules in the order shown.</p>
      <div className="row">
        {available.length > 0 && <button className="btn" disabled={!!status}
          onClick={() => select(all ? [] : available.map(m => m.id))}>{all ? 'Clear selection' : 'Select all ready'}</button>}
        {!!armed.length && <button className="btn" disabled={!!status} onClick={() => {
          armed.forEach(m => m.games.stop()); select([]); warn('');
        }}><Pause/>Stop all watching</button>}
      </div>
    </div>
    {members.map(m => {
      const why = issue(m);
      return <section className="panel game-member" key={m.id}>
        <Toggle label={<b>#{m.id} · {m.session.name}</b>} checked={m.armed || selected.includes(m.id)}
          disabled={!!status || !!m.armed || (!!why && !selected.includes(m.id))}
          set={v => { warn(''); select(v ? [...selected, m.id] : selected.filter(id => id !== m.id)); }}/>
        {why && <p className="dim">{why}</p>}
        {m.games.rules.filter(r => r.enabled).map(r => <div className="spread" key={r.game}>
          <span>{ruleName(r)}</span>
          <small>{r.slot !== undefined ? 'Switch to slot ' + r.slot :
            (r.automatic ? 'Auto-write · ' : 'Review · ') + (profiles?.get(r.profile)?.name ?? 'Library profile')}</small>
        </div>)}
      </section>;
    })}
    <p>Only controllers with an enabled game rule appear here. A process with the same executable name can trigger a rule. Detection starts after every selected controller passes verification.</p>
    {writes && <Notice kind="warn">Automatic writes replace settings and restart the controller. This can interrupt a game and wear flash memory. A local backup is saved first.</Notice>}
    {slots && <Notice>Experimental slot switches can change axes and button assignments during play. Stopping detection leaves the running slot active.</Notice>}
    {status && <p className="row" role="status"><LoaderCircle className="spin"/>{status}</p>}
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="actions">
      <button className="btn" disabled={!!status} onClick={close}>Close</button>
      <button className={'btn ' + (writes || slots ? 'risky' : 'primary')} disabled={disabled} onClick={() => void start()}>
        <Play/>Start watching{chosen.length > 0 && ' · ' + chosen.length}
      </button>
    </div>
  </Modal>;
}
