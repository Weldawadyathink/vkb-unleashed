import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Gamepad2, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { forGame, matcher, MAX_RULES, needsReview, ruleName, validateRules, type GameRule } from '../core/games';
import { getProfile, listProfiles, loadRules, storeRules, type Profile } from '../core/library';
import { applyToStick, sameConfig, type Session } from '../session';
import { Diff } from './Changes';
import { messageOf, Modal, Notice, Toggle } from './shared';
import type { DeviceActions } from './operations';

type Options = {
  session: Session; actions: DeviceActions; busy: boolean; changed: boolean; disconnected: boolean;
  load: (name: string, next: Uint8Array) => void;
};
type Offer = { name: string; next: Uint8Array; reason: string };

export function useGames(options: Options) {
  const { session, busy, changed, load } = options;
  const unit = window.unleashed && session.unit;
  const [rules, setRules] = useState<GameRule[]>([]);
  const [armed, arm] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [offer, setOffer] = useState<Offer>();
  const [status, setStatus] = useState('');
  const current = useRef(options);
  current.current = options;
  const stop = () => { arm(false); setStatus(''); setOffer(undefined); };

  useEffect(() => {
    let valid = true;
    if (unit) loadRules(unit).then(rows => { if (valid) setRules(rows); })
      .catch(e => { if (valid) setError(messageOf(e)); });
    return () => { valid = false; };
  }, [unit]);

  const save = async (rows: GameRule[]) => {
    if (!unit) return;
    stop(); setWorking(true); setError('');
    try { await storeRules(unit, rows); setRules(rows); return true; }
    catch (e) { setError(messageOf(e)); return false; }
    finally { setWorking(false); }
  };

  useEffect(() => {
    if (!armed || !unit || !window.unleashed) return;
    const detect = matcher(rules);
    let serial = 0, cancelled = false;
    const fail = (error: string) => { stop(); setError(error); };
    const match = async (r: GameRule, cycle: number) => {
      const p = await getProfile(r.profile);
      if (cancelled || serial !== cycle) return;
      const state = current.current;
      const { session: s, actions } = state;
      const next = forGame(s, p, r);
      const name = ruleName(r) + ' · ' + p.name;
      setOffer(undefined);
      if (sameConfig(s.original, next)) { setStatus(name + ' is already loaded.'); return; }
      const cooldown = 'vkb-unleashed:last-game-write:' + unit;
      const reason = !r.automatic ? 'Review before writing.' : needsReview({
        ...state, busy: state.busy || !!document.querySelector('dialog[open]'),
        checked: !!s.checked?.ok, lastAttempt: Number(localStorage.getItem(cooldown) || 0),
      }, Date.now());
      if (reason) {
        setOffer({ name, next, reason });
        setStatus(name + ' is ready for review.');
        return;
      }
      // This marker is written before USB I/O so even a failed write cannot cause a tight retry loop.
      localStorage.setItem(cooldown, String(Date.now()));
      setStatus('Applying ' + name + '…');
      actions.run((progress, repick) => applyToStick(s, next, progress, repick, 'game'), stored => {
        actions.replace(stored, p.name + ' loaded and verified.');
        setStatus(name + ' is active.');
      }, fail);
    };
    const unsubscribe = window.unleashed.watch(rules.filter(r => r.enabled && r.game).map(r => r.game), names => {
      if (cancelled) return;
      if (!names) return fail('Process detection stopped. Check system permissions and try again.');
      const event = detect(names);
      if (!event) return;
      serial++;
      if (!event.rule) { setOffer(undefined); setStatus('Waiting for a matching game.'); return; }
      void match(event.rule, serial).catch(e => { if (!cancelled) fail(messageOf(e)); });
    });
    return () => { cancelled = true; unsubscribe(); };
  }, [armed, rules, unit]);

  const banner = error ? <Notice kind="warn">{error} <button className="link" onClick={() => setError('')}>Dismiss</button></Notice> :
    offer ? <Notice><b>{offer.name}</b> {offer.reason}
      <div className="row">
        <button className="link" disabled={busy || changed} onClick={() => { load(offer.name, offer.next); setOffer(undefined); }}>Review profile</button>
        <button className="link" onClick={() => { setOffer(undefined); setStatus('Skipped this switch.'); }}>Skip</button>
      </div>
      {changed && <p>Finish or discard current edits to review this profile.</p>}
    </Notice> : null;
  return { rules, armed, status, working, save, stop, banner, start: () => { setError(''); setStatus('Waiting for a matching game.'); arm(true); } };
}

type Games = ReturnType<typeof useGames>;

export function GameProfiles({ session, games }: { session: Session; games: Games }) {
  const { rules, armed, working, save } = games;
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [error, setError] = useState('');
  const [add, setAdd] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const fetch = () => listProfiles().then(list => setProfiles(list.filter(p => p.kind === 'profile'))).catch(e => setError(messageOf(e)));
  useEffect(() => {
    void fetch();
    window.addEventListener('profiles-changed', fetch);
    return () => window.removeEventListener('profiles-changed', fetch);
  }, []);
  if (!session.unit || !window.unleashed) return <Notice>Open a connected controller in the desktop app to match game profiles.</Notice>;
  const change = (n: number, offset: number) => {
    const next = rules.slice();
    next.splice(n + offset, 0, ...next.splice(n, 1));
    void save(next);
  };
  const hasWrite = rules.some(r => r.enabled && r.automatic);
  const configured = rules.some(r => r.enabled && r.game);
  const item = (r: GameRule) => profiles.find(p => p.id === r.profile && p.updated === r.version);
  const missing = rules.some(r => r.enabled && !item(r));
  const blocked = working || !configured || missing;
  return <>
    {session.source === 'demo' && <Notice>Demo rules use the simulated controller. The desktop app checks real executable names when you start watching.</Notice>}
    {error && <Notice kind="warn">{error}</Notice>}
    <section className="panel">
      <div className="spread">
        <div><h2>Game detection <span className={armed ? 'pill ok' : 'pill'}>{armed ? 'Watching' : 'Paused'}</span></h2>
          <p className="dim">{games.status || 'Start watching to match running games for this session.'}</p></div>
        {armed ? <button className="btn" onClick={games.stop}><Pause/>Stop watching</button> :
          <button className="btn primary" disabled={blocked} onClick={() => hasWrite ? setConfirm(true) : games.start()}><Play/>Start watching</button>}
      </div>
      <p className="dim">The first matching rule wins after two checks, four seconds apart. Calibration stays with the controller. Editing rules pauses detection.</p>
    </section>
    <section className="panel">
      <div className="spread"><h2>Switching rules</h2>
        <button className="btn" disabled={working || rules.length >= MAX_RULES} onClick={() => { void fetch(); setAdd(true); }}><Plus/>Add rule</button></div>
      {!rules.length && <div className="empty"><Gamepad2 size={36}/><h3>No games assigned</h3>
        <p>Save a profile in the library, then match it to an executable like DCS.exe or X-Plane.</p></div>}
      {rules.map((r, i) => <div className="profile-item" key={r.game}>
        <Toggle label={<span><b>{ruleName(r)}</b><small>{item(r)?.name ?? 'Missing or changed profile · recreate rule'} · {r.automatic ? 'Automatic write' : 'Review first'}</small></span>}
          checked={r.enabled} disabled={working} set={v => void save(rules.map(row => row === r ? { ...row, enabled: v } : row))}/>
        <div className="row">
          <button className="icon-btn" aria-label={'Raise priority of ' + ruleName(r)} disabled={working || !i} onClick={() => change(i, -1)}><ArrowUp/></button>
          <button className="icon-btn" aria-label={'Lower priority of ' + ruleName(r)} disabled={working || i === rules.length - 1} onClick={() => change(i, 1)}><ArrowDown/></button>
          <button className="icon-btn" aria-label={'Remove ' + ruleName(r)} disabled={working} onClick={() => void save(rules.filter(row => row !== r))}><Trash2/></button>
        </div>
      </div>)}
      {missing && <Notice kind="warn">Update or disable rules with a missing or modified profile.</Notice>}
      <p className="dim">Only exact process names are matched on this computer. No process list is saved or uploaded. Closing the workspace stops detection.</p>
    </section>
    {add && <AddRule session={session} profiles={profiles} games={games} close={() => setAdd(false)}/>}
    {confirm && <Modal title="Enable automatic writes?" onClose={() => setConfirm(false)}>
      <Notice kind="warn">Automatic rules replace settings and restart the controller when a matching process is detected. This can interrupt a game or wear flash memory. Any process with the same name can trigger the rule.</Notice>
      {rules.filter(r => r.enabled && r.automatic).map(r => <p key={r.game}><b>{ruleName(r)}</b> → {item(r)?.name}</p>)}
      <p>Each switch saves a verified local backup and checks the controller after restart. An open dialog, unsaved edits or another automatic write within two minutes will require manual review.</p>
      <div className="actions"><button className="btn" onClick={() => setConfirm(false)}>Cancel</button>
        <button className="btn risky" disabled={blocked} onClick={() => { setConfirm(false); games.start(); }}>Enable for this session</button></div>
    </Modal>}
  </>;
}

function AddRule({ games, profiles, session, close }: { games: Games; profiles: Profile[]; session: Session; close: () => void }) {
  const [game, setGame] = useState('');
  const [exit, setExit] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [id, select] = useState('');
  const profile = profiles.find(p => p.id === id);
  const rule: GameRule = { game: exit ? '' : game.trim(), automatic, enabled: true, profile: id, version: profile?.updated ?? 0 };
  const duplicate = games.rules.some(r => r.game.toLowerCase() === rule.game.toLowerCase());
  let issue = '', next: Uint8Array | undefined;
  if (profile) {
    try { validateRules([rule]); next = forGame(session, profile, rule); } catch (e) { issue = messageOf(e); }
  }
  const disabled = games.working || (!game.trim() && !exit) || duplicate || !next;
  return <Modal title="Add game rule" onClose={close} locked={games.working}>
    {!profiles.length ? <p>Save a named profile in the library first.</p> : <>
      <Toggle label="When all matched games close" checked={exit} set={setExit}/>
      {!exit && <label className="stack">Executable name<input autoFocus value={game} onChange={e => setGame(e.target.value)}
        maxLength={128} placeholder={window.unleashed?.platform === 'win32' ? 'DCS.exe' : 'X-Plane'}/></label>}
      <label className="stack">Profile<select value={id} onChange={e => select(e.target.value)}>
        <option value="">Select saved profile</option>{profiles.map(p => <option key={p.id} value={p.id}>{p.name} · {p.device}</option>)}
      </select></label>
      <Toggle label="Write to the controller automatically" checked={automatic} set={setAutomatic}/>
      <p className="dim">{automatic ? 'Use a verified profile saved immediately after reading or writing this controller.' : 'Matching offers a review. You decide when to write.'}</p>
      {issue && <Notice kind="warn">{issue}</Notice>}
      {(exit || rule.game) && duplicate && <Notice kind="warn">This rule already exists.</Notice>}
      {next && <><h3>Differences from the controller</h3>
        {sameConfig(session.original, next) ? <p>Already active.</p> : <Diff before={session.original} after={next}/>}</>}
    </>}
    <div className="actions"><button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={disabled} onClick={async () => { if (await games.save([...games.rules, rule])) close(); }}>Save rule</button></div>
  </Modal>;
}
