import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowRightLeft, FolderOpen, Gamepad2, Pause, Pencil, Play, Plus, ScanSearch, Trash2 } from 'lucide-react';
import { firstGame, forGame, matcher, MAX_RULES, needsReview, ruleName, validGameName, validateRules, type GameRule, type SlotRule } from '../core/games';
import { activeRestriction } from '../core/activeSlot';
import type { GameControl } from '../gameDetection';
import { checkGameSlots, reviewGameSlot, type SlotReview, type VerifiedSlots } from '../gameSlots';
import { switchRefusal } from '../slots';
import { canReadStrings, readMetadata } from '../usbMetadata';
import { getProfile, listProfiles, loadRules, storeRules, type Profile } from '../core/library';
import { applyToStick, sameConfig, type Session } from '../session';
import { Diff } from './Diff';
import { messageOf, Modal, Notice, range, Toggle } from './shared';
import type { DeviceActions } from './operations';

const RuleTransfer = lazy(() => import('./RuleTransfer').then(m => ({ default: m.RuleTransfer })));

type Options = {
  session: Session; actions: DeviceActions; busy: boolean; changed: boolean; disconnected: boolean;
  load: (name: string, next: Uint8Array) => void;
};
type Offer = { name: string; next: Uint8Array; reason: string };

// One controller at a time. A restart may need the shared USB picker, and serial
// execution lets a pending match expire before any write to the next device.
let gameQueue = Promise.resolve();

export function useGames(options: Options) {
  const { session, busy, changed, load } = options;
  const unit = window.unleashed && session.unit;
  const [rules, setRules] = useState<GameRule[]>([]);
  const [armed, arm] = useState(false);
  const [loading, setLoading] = useState(!!unit);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [offer, setOffer] = useState<Offer>();
  const [status, setStatus] = useState('');
  const current = useRef(options);
  current.current = options;
  const permits = useRef<VerifiedSlots>();
  const stop = useCallback(() => { permits.current = undefined; arm(false); setStatus(''); setOffer(undefined); }, []);
  const begin = useCallback((verified?: VerifiedSlots) => {
    permits.current = verified; setError(''); setOffer(undefined);
    setStatus('Waiting for a matching game.'); arm(true);
  }, []);
  const control = useMemo<GameControl | undefined>(() => {
    if (!unit || working || loading || !rules.some(r => r.enabled && r.game)) return;
    return { rules, begin, stop, ready() {
      const state = current.current;
      if (state.disconnected) return 'Reconnect the controller.';
      if (state.changed) return 'Finish profile and macro edits first.';
      if (state.session !== session) return 'The workspace changed. Check the controller again.';
      if (armed) return 'Already watching.';
      return '';
    } };
  }, [unit, session, working, loading, rules, begin, stop, armed, options.changed, options.disconnected]);

  useEffect(() => {
    let valid = true;
    if (!unit) { setLoading(false); return; }
    setLoading(true);
    loadRules(unit).then(rows => { if (valid) setRules(rows); })
      .catch(e => { if (valid) { setRules([]); setError(messageOf(e)); } })
      .finally(() => { if (valid) setLoading(false); });
    return () => { valid = false; };
  }, [unit]);

  const save = async (rows: GameRule[]) => {
    if (!unit || loading || working) return false;
    // Update the controlled checkbox in the click event. Detection stays paused
    // and controls stay locked until the IndexedDB transaction has committed.
    stop(); setWorking(true); setError(''); setRules(rows);
    try { await storeRules(unit, rows, rules); return true; }
    catch (e) { setRules(rules); setError(messageOf(e)); return false; }
    finally { setWorking(false); }
  };

  const start = () => {
    setError(''); setOffer(undefined);
    if (!rules.some(r => r.enabled && r.slot !== undefined)) { begin(); return; }
    if (options.changed || options.disconnected) {
      setError('Connect this controller and finish your edits before verifying slots.');
      return;
    }
    options.actions.run(progress => checkGameSlots(session, rules, progress), begin);
  };

  const deviceInfo = () => {
    stop();
    options.actions.run(() => readMetadata(session, 'info'), () => setError(''));
  };

  const review = (slot: number, done: (review: SlotReview) => void) => {
    stop();
    options.actions.run(progress => {
      progress('Checking slot ' + slot + ' against the primary profile…');
      return reviewGameSlot(session, slot);
    }, done);
  };

  useEffect(() => {
    if (!armed || !unit || !window.unleashed) return;
    const desktop = window.unleashed;
    const names = rules.filter(r => r.enabled && r.game).map(r => r.game);
    const detect = matcher(rules);
    let serial = 0, cancelled = false;
    const fail = (error: string) => { stop(); setError(error); };
    const match = async (r: GameRule, cycle: number) => {
      const confirmGame = async () => {
        if (cancelled || cycle !== serial) return false;
        const active = firstGame(rules, await desktop.running(names));
        return !cancelled && cycle === serial && (r.game ? active === r : !active);
      };
      if (r.slot !== undefined) {
        const state = current.current;
        const { session: s, actions } = state;
        const allowed = permits.current;
        if (!allowed) throw new Error('Start game detection again to verify onboard profiles.');
        const reason = needsReview({ ...state, busy: state.busy || !!document.querySelector('dialog[open]'),
          checked: !!s.checked?.ok, lastAttempt: 0 }, Date.now());
        setOffer(undefined);
        if (reason) { setStatus(ruleName(r) + ' · Skipped slot switch. ' + reason); return; }
        setStatus('Selecting slot ' + r.slot + '…');
        await actions.run(progress => allowed(s, r, progress, async () => await confirmGame() && permits.current === allowed),
          () => { if (!cancelled && cycle === serial) setStatus(ruleName(r) + ' · Slot ' + r.slot + ' is active.'); }, fail);
        return;
      }
      const p = await getProfile(r.profile);
      if (cancelled || serial !== cycle) return;
      const state = current.current;
      const { session: s, actions } = state;
      const next = forGame(s, p, r);
      const name = ruleName(r) + ' · ' + p.name;
      setOffer(undefined);
      const restriction = activeRestriction(s.transport);
      if (!restriction && sameConfig(s.original, next)) { setStatus(name + ' is already loaded.'); return; }
      const cooldown = 'vkb-unleashed:last-game-write:' + unit;
      const reason = restriction || (!r.automatic ? 'Review before writing.' : needsReview({
        ...state, busy: state.busy || !!document.querySelector('dialog[open]'),
        checked: !!s.checked?.ok, lastAttempt: Number(localStorage.getItem(cooldown) || 0),
      }, Date.now()));
      if (reason) {
        setOffer({ name, next, reason });
        setStatus(name + ' is ready for review.');
        return;
      }
      setStatus('Applying ' + name + '…');
      await actions.run((progress, repick) => applyToStick(s, next, progress, repick, { confirmGame: async () => {
        if (!await confirmGame()) return false;
        // A cancelled match does not consume the cooldown. A failed write does.
        localStorage.setItem(cooldown, String(Date.now()));
        return true;
      } }), stored => {
        actions.replace(stored, p.name + ' loaded and verified.');
        if (!cancelled && cycle === serial) setStatus(name + ' is active.');
      }, fail);
    };
    const unsubscribe = desktop.watch(names, running => {
      if (cancelled) return;
      if (!running) return fail('Process detection stopped. Check system permissions and try again.');
      const event = detect(running);
      if (!event) return;
      serial++;
      if (!event.rule) { setOffer(undefined); setStatus('Waiting for a matching game.'); return; }
      const { rule } = event, cycle = serial;
      gameQueue = gameQueue.then(async () => {
        if (cancelled || cycle !== serial) return;
        await match(rule, cycle);
        // Give React a chance to remove the previous progress dialog.
        await new Promise(resolve => setTimeout(resolve, 0));
      }).catch(e => { if (!cancelled) fail(messageOf(e)); });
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
  return { control, rules, armed, status, working: working || loading, error, save, stop, banner, start, review, deviceInfo,
    summary: error || status, attention: !!(error || offer) };
}

export type Games = ReturnType<typeof useGames>;

export function GameProfiles({ session, games }: { session: Session; games: Games }) {
  const { rules, armed, working, save } = games;
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [error, setError] = useState('');
  const [editor, edit] = useState<{ rule?: GameRule }>();
  const [transfer, showTransfer] = useState(false);
  const [message, notify] = useState('');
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
  const hasWrite = rules.some(r => r.enabled && r.automatic && r.slot === undefined);
  const hasSlots = rules.some(r => r.enabled && r.slot !== undefined);
  const info = session.capability;
  const slotTitle = (n: number) => 'Slot ' + n + (info?.profiles[n] ? ' · ' + info.profiles[n] : '');
  const unavailable = rules.find(r => r.enabled && r.slot !== undefined && switchRefusal(session, r.slot));
  const names = rules.filter(r => r.enabled && r.game).map(r => r.game);
  const configured = names.length > 0;
  const item = (r: GameRule) => r.slot === undefined ? profiles.find(p => p.id === r.profile && p.updated === r.version) :
    { name: slotTitle(r.slot) };
  const missing = rules.some(r => r.enabled && !item(r));
  const blocked = working || !configured || missing || !!unavailable;
  return <>
    {session.source === 'demo' && <Notice>Demo rules use the simulated controller. Testing a rule or starting detection checks real executable names on this computer.</Notice>}
    {error && <Notice kind="warn">{error}</Notice>}
    {message && <Notice kind="ok">{message} <button className="link" onClick={() => notify('')}>Dismiss</button></Notice>}
    <section className="panel">
      <div className="spread">
        <div><h2>Game detection <span className={armed ? 'pill ok' : 'pill'}>{armed ? 'Watching' : 'Paused'}</span></h2>
          <p className="dim">{games.status || 'Start watching to match running games for this session.'}</p></div>
        {armed ? <button className="btn" onClick={games.stop}><Pause/>Stop watching</button> :
          <button className="btn primary" disabled={blocked} onClick={() => hasWrite || hasSlots ? setConfirm(true) : games.start()}><Play/>Start watching</button>}
      </div>
      <p className="dim">The first matching rule wins after two checks, four seconds apart. Editing rules pauses detection.</p>
      {!armed && configured && <GameCheck key={JSON.stringify(names)} names={names} disabled={working}/>}
      {canReadStrings(session) && <div className="row">
        <button className="btn" disabled={working || armed} onClick={games.deviceInfo}>Read onboard profiles</button>
        <small>{info?.slots ? range(8).filter(n => info.slots! & (1 << n)).length + ' stored profiles' :
          'For compatible XT2 controllers. Choose the same device again if asked.'}</small>
      </div>}
      {unavailable?.slot !== undefined && <Notice kind="warn">{switchRefusal(session, unavailable.slot)}</Notice>}
    </section>
    <section className="panel game-rules">
      <div className="spread"><h2>Switching rules</h2>
        <div className="row">
          <button className="btn" disabled={working} onClick={() => {
            games.stop(); notify(''); showTransfer(true);
          }}><ArrowRightLeft/>Transfer rules</button>
          <button className="btn" disabled={working || rules.length >= MAX_RULES} onClick={() => {
            games.stop(); notify(''); void fetch(); edit({});
          }}><Plus/>Add rule</button>
        </div>
      </div>
      {!rules.length && <div className="empty"><Gamepad2 size={36}/><h3>No games assigned</h3>
        <p>Match a library profile or an onboard slot to an executable like DCS.exe or X-Plane.</p></div>}
      {rules.map((r, i) => <div className="profile-item" key={r.game}>
        <Toggle label={<span><b>{ruleName(r)}</b><small>{item(r)?.name ?? 'Missing or changed profile · edit rule'} · {r.slot !== undefined ? 'On the fly' : r.automatic ? 'Automatic write' : 'Review first'}</small></span>}
          checked={r.enabled} disabled={working} set={v => void save(rules.map(row => row === r ? { ...row, enabled: v } : row))}/>
        <div className="row">
          <button className="icon-btn" aria-label={'Edit rule for ' + ruleName(r)} title="Edit rule" disabled={working} onClick={() => {
            games.stop(); notify(''); void fetch(); edit({ rule: r });
          }}><Pencil/></button>
          <button className="icon-btn" aria-label={'Raise priority of ' + ruleName(r)} disabled={working || !i} onClick={() => change(i, -1)}><ArrowUp/></button>
          <button className="icon-btn" aria-label={'Lower priority of ' + ruleName(r)} disabled={working || i === rules.length - 1} onClick={() => change(i, 1)}><ArrowDown/></button>
          <button className="icon-btn" aria-label={'Remove ' + ruleName(r)} disabled={working} onClick={() => void save(rules.filter(row => row !== r))}><Trash2/></button>
        </div>
      </div>)}
      {missing && <Notice kind="warn">Update or disable rules with a missing or modified profile.</Notice>}
      <p className="dim">Only exact process names are matched on this computer. No process list is saved or uploaded. Switching controllers keeps detection on. Closing this workspace stops it.</p>
    </section>
    {editor && <RuleEditor original={editor.rule} session={session} profiles={profiles} games={games} close={() => edit(undefined)}/>}
    {transfer && <Suspense fallback={<p>Opening game rules…</p>}><RuleTransfer session={session} games={games} close={success => {
      showTransfer(false);
      if (success) { notify(success); void fetch(); }
    }}/></Suspense>}
    {confirm && <Modal title={hasWrite ? 'Enable automatic writes?' : 'Enable onboard switching?'} onClose={() => setConfirm(false)}>
      {hasWrite && <Notice kind="warn">Automatic library rules replace settings and restart the controller when a matching process is detected. This can interrupt a game or wear flash memory.</Notice>}
      {hasSlots && <Notice>Onboard rules use the experimental on-the-fly command. Each slot is checked against your reviewed settings before watching starts. Active axes and bindings may change immediately.</Notice>}
      <p>Any process with the same executable name can trigger a matching rule.</p>
      {rules.filter(r => r.enabled && r.automatic).map(r => <p key={r.game}><b>{ruleName(r)}</b> → {item(r)?.name}</p>)}
      {hasWrite && <p>Each library write saves a verified local backup and checks the controller after restart. An open dialog, unsaved edits or another automatic write within two minutes will require manual review.</p>}
      {hasSlots && <p>Onboard switches are skipped while the workspace is busy or has unsaved edits. Return to slot 0 before writing any settings. Add an exit rule for slot 0 if you want to return automatically.</p>}
      <div className="actions"><button className="btn" onClick={() => setConfirm(false)}>Cancel</button>
        <button className="btn risky" disabled={blocked} onClick={() => { setConfirm(false); games.start(); }}>Enable for this session</button></div>
    </Modal>}
  </>;
}

/** Read a single snapshot without entering the watcher, requesting a slot or touching USB. */
function GameCheck({ names, single = false, disabled }: { names: string[]; single?: boolean; disabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const [result, show] = useState('');
  const check = window.unleashed?.running;
  if (!check) return null;
  const test = async () => {
    setBusy(true);
    show('');
    try {
      const found = await check(names);
      const matches = names.filter(name => found.includes(name));
      if (!matches.length) show(single ? 'No match. Start the game and check its executable name.' : 'No enabled game matches right now.');
      else if (single) show('Running now · ' + matches[0]);
      else show('First match · ' + matches[0] + (matches.length > 1 ? ' · Also running · ' + matches.slice(1).join(', ') : ''));
    } catch { show('Couldn’t check running games. Check system permissions and try again.'); }
    finally { setBusy(false); }
  };
  return <div className="row game-check">
    <button className="btn" disabled={busy || disabled} onClick={() => void test()}><ScanSearch/>{busy ? 'Checking…' : single ? 'Test match' : 'Test rules'}</button>
    <small role="status">{result || 'Checks once without switching profiles.'}</small>
  </div>;
}

function GameName({ game, set }: { game: string; set: (game: string) => void }) {
  const [picking, lock] = useState(false);
  const [error, warn] = useState('');
  const pick = window.unleashed?.chooseGame;
  const choose = async () => {
    lock(true);
    warn('');
    try {
      const next = await pick?.();
      if (next && validGameName(next)) set(next);
      else if (next !== undefined) warn('Choose a game executable or enter its name.');
    } catch (e) { warn(messageOf(e)); }
    finally { lock(false); }
  };
  const name = game.trim();
  return <div className="stack">
    <label className="stack">Executable name<input autoFocus value={game} disabled={picking}
      onChange={e => { set(e.target.value); warn(''); }} maxLength={128}
      placeholder={window.unleashed?.platform === 'win32' ? 'DCS.exe' : 'X-Plane'}/></label>
    {pick && <div className="row">
      <button className="btn" disabled={picking} onClick={() => void choose()}><FolderOpen/>Choose game</button>
      <small>Only the executable name is saved.</small>
    </div>}
    {error && <Notice kind="warn">{error}</Notice>}
    <GameCheck key={name} names={[name]} single disabled={picking || !name || !validGameName(name)}/>
  </div>;
}

function RuleEditor({ games, profiles, session, close, original }: {
  games: Games; profiles: Profile[]; session: Session; close: () => void; original?: GameRule;
}) {
  const [game, setGame] = useState(original?.game ?? '');
  const [exit, setExit] = useState(original?.game === '');
  const [automatic, setAutomatic] = useState(!!original && original.slot === undefined && original.automatic &&
    profiles.some(p => p.id === original.profile && p.updated === original.version));
  const [id, select] = useState(original?.slot !== undefined ? 'slot:' + original.slot : original?.profile ?? '');
  const enabled = original?.enabled ?? true;
  const [review, viewed] = useState<SlotReview>();
  const profile = profiles.find(p => p.id === id);
  const slots = range(8).filter(n => ((session.capability?.slots ?? 0) & (1 << n)) && !switchRefusal(session, n));
  const slot = slots.find(n => id === 'slot:' + n);
  const name = exit ? '' : game.trim();
  const slotRule: SlotRule | undefined = slot === undefined ? undefined : {
    game: name, automatic: true, enabled, slot, fingerprint: review?.slot === slot ? review.fingerprint : '',
  };
  const rule: GameRule = slotRule ?? { game: name, automatic, enabled, profile: id, version: profile?.updated ?? 0 };
  const duplicate = games.rules.some(r => r !== original && r.game.toLowerCase() === rule.game.toLowerCase());
  let issue = '', next: Uint8Array | undefined;
  if (profile || slotRule?.fingerprint) {
    try { validateRules([rule]); next = profile ? forGame(session, profile, rule) : review?.block; }
    catch (e) { issue = messageOf(e); }
  }
  const disabled = games.working || (!game.trim() && !exit) || duplicate || !next;
  return <Modal title={original ? 'Edit game rule' : 'Add game rule'} onClose={close} locked={games.working}>
    {games.error && <Notice kind="warn">{games.error}</Notice>}
    {original && !enabled && <p>This rule will stay disabled until you enable it in the list.</p>}
    {original?.slot !== undefined && !slots.includes(original.slot) && <Notice kind="warn">Read onboard profiles first to use slot {original.slot} or choose a different target.</Notice>}
    {!profiles.length && !slots.length ? <p>Save a named profile in the library or use Read onboard profiles first.</p> : <>
      <Toggle label="When all matched games close" checked={exit} set={setExit}/>
      {!exit && <GameName game={game} set={setGame}/>}
      <label className="stack">Profile<select value={profile || slot !== undefined ? id : ''} onChange={e => {
        select(e.target.value); viewed(undefined); setAutomatic(false);
      }}>
        <option value="">Select saved profile</option>
        {!!profiles.length && <optgroup label="Profile library">{profiles.map(p =>
          <option key={p.id} value={p.id}>{p.name} · {p.device}</option>)}</optgroup>}
        {!!slots.length && <optgroup label="Onboard profiles">{slots.map(n =>
          <option key={n} value={'slot:' + n}>Slot {n} · {session.capability?.profiles[n] || (n ? 'Stored' : 'Primary')}</option>)}</optgroup>}
      </select></label>
      {slot === undefined ? <>
        <Toggle label="Write to the controller automatically" checked={automatic} set={setAutomatic}/>
        <p className="dim">{automatic ? 'Use a verified profile saved immediately after reading or writing this controller.' : 'Matching offers a review. You decide when to write.'}</p>
      </> : <>
        <p>Switch on the fly without uploading settings. Verify this slot and review its bindings before saving.</p>
        <button className="btn" disabled={games.working} onClick={() => games.review(slot, viewed)}>Verify slot {slot}</button>
      </>}
      {issue && <Notice kind="warn">{issue}</Notice>}
      {(exit || rule.game) && duplicate && <Notice kind="warn">This rule already exists.</Notice>}
      {next && <><h3>Differences from the controller</h3>
        {sameConfig(session.original, next) ? <p>Already active.</p> : <Diff session={session} before={session.original} after={next}/>}</>}
    </>}
    <div className="actions"><button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={disabled} onClick={async () => {
        const rows = original ? games.rules.map(r => r === original ? rule : r) : [...games.rules, rule];
        if (await games.save(rows)) close();
      }}>Save rule</button></div>
  </Modal>;
}
