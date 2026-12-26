import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRightLeft, ArrowUp, House, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { MAX_RULES, ruleName, validGameName, type SlotRule } from '../core/games';
import { loadRules, storeRules } from '../core/library';
import type { NgRead } from '../core/v20Usb';
import { gameSlotIssue, reviewV20Games, slotRules, watchV20Games, type V20GameReview, type V20GameRun } from '../v20Games';
import type { WorkspaceStatus } from './WorkspaceList';
import { Background } from './Background';
import { GameCheck, GameName } from './GameName';
import { RuleFiles } from './RuleFiles';
import { Differences } from './V20Compare';
import { messageOf, Modal, Notice, Toggle } from './shared';

export function V20Games({ id, update, visible, home, read, run, lost, progress, close }: {
  id: number; update: (id: number, status: Omit<WorkspaceStatus, 'session'>) => void;
  visible: boolean; home: () => void;
  read: NgRead; run: V20GameRun; lost: boolean; progress: string; close: () => void;
}) {
  const [unit, identify] = useState('');
  const [rules, list] = useState<SlotRule[]>([]);
  const [error, warn] = useState('');
  const [status, report] = useState('');
  const [working, lock] = useState(false);
  const [review, verify] = useState<V20GameReview>();
  const [index, edit] = useState<number>();
  const [transfer, showTransfer] = useState(false);
  const [notice, notify] = useState('');
  const [confirm, ask] = useState(false);
  const [armed, watch] = useState(false);
  const watcher = useRef<AbortController>();
  const mounted = useRef(true);
  const stop = useCallback(() => {
    watcher.current?.abort(); watcher.current = undefined;
    watch(false); report('');
  }, []);
  const fail = (e: unknown) => { stop(); warn(messageOf(e)); };
  useEffect(() => {
    mounted.current = true;
    let current = true;
    void read.gameKey().then(async key => {
      const saved = slotRules(await loadRules(key));
      if (current) { identify(key); list(saved); }
    }).catch(e => { if (current) warn(messageOf(e)); });
    return () => { current = false; mounted.current = false; watcher.current?.abort(); };
  }, [read]);
  useEffect(() => { if (lost) stop(); }, [lost, stop]);
  const busy = !!progress || working;
  // While another workspace is visible, keep the verified session and
  // abort signal alive without a blocking modal. An external stop should
  // release the handle as soon as any pending operation has settled.
  useEffect(() => {
    if (!visible && !armed && !busy && !error) close();
  }, [visible, armed, busy, error, close]);
  const summary = error || (armed ? progress || status || 'Waiting for a matching game.' : '');
  useEffect(() => update(id, { armed, stopV20: armed ? stop : undefined, gameStatus: summary, attention: !visible && !!error }),
    [id, update, armed, stop, summary, visible, error]);
  useEffect(() => () => update(id, { armed: false, stopV20: undefined, gameStatus: '', attention: false }), [id, update]);
  const blocked = !unit || busy || lost || armed;
  const names = rules.filter(r => r.enabled && r.game).map(r => r.game);
  const title = (slot: number) => 'Slot ' + slot + (read.slots.includes(slot) ? ' · ' + read.profileName(slot) : '');
  const save = async (next: SlotRule[]) => {
    if (blocked) return false;
    warn(''); notify(''); lock(true); list(next);
    try {
      await storeRules(unit, next, rules);
      edit(undefined);
      return true;
    } catch (e) { list(rules); fail(e); return false; }
    finally { lock(false); }
  };
  const move = (i: number, j: number) => {
    const next = rules.slice();
    [next[i], next[j]] = [next[j], next[i]];
    void save(next);
  };
  const inspect = async (i?: number) => {
    if (blocked) return;
    warn(''); notify(''); lock(true); verify(undefined);
    try {
      const fresh = await reviewV20Games(read, run);
      verify(fresh); edit(i);
    } catch (e) { fail(e); }
    finally { lock(false); }
  };
  const start = async () => {
    if (blocked || !window.unleashed || !names.length) return;
    const controller = watcher.current = new AbortController();
    warn(''); lock(true); ask(false);
    try {
      await watchV20Games(read, run, window.unleashed, rules, controller.signal, report, fail, stop);
      if (mounted.current && !controller.signal.aborted) watch(true);
    } catch (e) { fail(e); }
    finally { lock(false); }
  };
  function dismiss() {
    if (busy) return;
    if (index !== undefined) { edit(undefined); warn(''); return; }
    if (confirm) { ask(false); return; }
    stop(); close();
  }
  if (!visible) return null;
  if (transfer) {
    const verified = new Map(review?.map(row => [row.slot, row]));
    const disconnected = 'USB disconnected. Reopen the controller to start a new session.';
    return <RuleFiles games={{ rules, working: busy, error: lost ? disconnected : error, save: rows => save(slotRules(rows)) }}
      title={title} reviews={verified} reset={() => { verify(undefined); warn(''); }}
      refusal={n => lost ? disconnected : !read.slots.includes(n) ? 'Slot is missing on this controller' :
        verified.get(n)?.issue ?? ''}
      close={message => { notify(message ?? ''); warn(''); verify(undefined); showTransfer(false); }}
      checks={(slots, locked) => !slots.length ? null : !review ? <>
        <button className="btn" disabled={locked} onClick={() => inspect()}>Verify stored profiles</button>
        {progress && <p role="status">{progress}</p>}
      </> : <>
        <p>Check each slot and its bindings before selecting the matching rules above.</p>
        {slots.map(n => {
          const row = verified.get(n);
          if (!row) return null;
          return <details key={n} open>
            <summary>{title(n)}</summary>
            {n ? <Differences data={row.data} baseline={row.primary}/> : <p>This rule selects the primary profile.</p>}
          </details>;
        })}
      </>}/>;
  }
  return <Modal title="V20 game profiles" wide locked={busy} onClose={dismiss}>
    {lost && <Notice kind="warn">USB disconnected. Reopen the controller to start a new session.</Notice>}
    {error && <Notice kind="warn">{error}</Notice>}
    {notice && <Notice kind="ok">{notice} <button className="link" onClick={() => notify('')}>Dismiss</button></Notice>}
    {progress && <p role="status">{progress}</p>}
    {index !== undefined && review ? <Editor review={review} original={rules[index]} title={title}
      disabled={blocked} cancel={dismiss} save={rule => {
        const next = rules.slice(); next[index] = rule; void save(next);
      }}/> : confirm ? <>
      <Notice kind="warn">Experimental. The controller can change axes, buttons, keyboard and mouse output while you play. Verify each profile before starting. The app will check the stored profiles again.</Notice>
      <p>Only on-the-fly switches are allowed. Keep this dialog open, minimize the app or choose Keep watching and go home. Stopping leaves the last slot active.</p>
      <div className="actions"><button className="btn" onClick={dismiss}>Cancel</button>
        <button className="btn primary" disabled={blocked} onClick={start}>Enable for this session</button></div>
    </> : <>
      <div className="spread">
        <h2>Game detection <span className={'pill' + (armed ? ' ok' : '')}>{armed ? 'Watching' : 'Paused'}</span></h2>
        {armed ? <div className="row"><Background/><button className="btn" onClick={stop}><Pause/>Stop watching</button></div> :
          <button className="btn primary" disabled={blocked || !names.length} onClick={() => ask(true)}><Play/>Start watching</button>}
      </div>
      <p className="dim">The first matching game after two checks wins. The app switches stored profiles without uploading a draft.</p>
      {armed && <p role="status">{status || 'Waiting for a matching game.'}</p>}
      {!armed && names.length > 0 && <GameCheck key={JSON.stringify(names)} names={names} disabled={blocked}/>}
      <section className="game-rules">
        <div className="spread"><h3>Switching rules</h3>
          <div className="row">
            <button className="btn" disabled={blocked} onClick={() => {
              warn(''); notify(''); verify(undefined); showTransfer(true);
            }}><ArrowRightLeft/>Transfer rules</button>
            <button className="btn" disabled={blocked || rules.length >= MAX_RULES} onClick={() => inspect(rules.length)}><Plus/>Add rule</button>
          </div>
        </div>
        {!rules.length && <p className="dim">Add a game by executable name. Each rule needs a review of the stored slot against the primary.</p>}
        {rules.map((r, i) => <div className="profile-item" key={r.game}>
          <Toggle label={<span><b>{ruleName(r)}</b><small>{title(r.slot)}</small></span>} checked={r.enabled}
            disabled={blocked} set={enabled => void save(rules.map(row => row === r ? { ...row, enabled } : row))}/>
          <div className="row">
            <button className="icon-btn" disabled={blocked} aria-label={'Edit rule for ' + ruleName(r)} onClick={() => inspect(i)}><Pencil/></button>
            <button className="icon-btn" disabled={blocked || !i} aria-label={'Raise priority of ' + ruleName(r)} onClick={() => move(i, i - 1)}><ArrowUp/></button>
            <button className="icon-btn" disabled={blocked || i === rules.length - 1} aria-label={'Lower priority of ' + ruleName(r)} onClick={() => move(i, i + 1)}><ArrowDown/></button>
            <button className="icon-btn" disabled={blocked} aria-label={'Remove ' + ruleName(r)} onClick={() => save(rules.filter(row => row !== r))}><Trash2/></button>
          </div>
        </div>)}
      </section>
      {armed && <p>Choose the controller in Open workspaces to return here. Closing this dialog stops game detection for this controller.</p>}
      <div className="actions">
        <button className="btn" disabled={busy} onClick={dismiss}>{armed ? 'Stop and close' : 'Done'}</button>
        {armed && <button className="btn primary" disabled={busy || lost} onClick={home}>
          <House/>Keep watching and go home
        </button>}
      </div>
    </>}
  </Modal>;
}

function Editor({ review, original, title, disabled, cancel, save }: {
  review: V20GameReview; original?: SlotRule; title: (slot: number) => string; disabled: boolean;
  cancel: () => void; save: (rule: SlotRule) => void;
}) {
  const [game, type] = useState(original?.game ?? '');
  const [exit, whenClosed] = useState(original?.game === '');
  const [slot, choose] = useState(original?.slot ?? 0);
  const [checked, accept] = useState(false);
  const record = review.find(r => r.slot === slot);
  const key = exit ? '' : game.trim();
  const previous = original && gameSlotIssue(review, original);
  return <>
    <h2>{original ? 'Review game rule' : 'Add game rule'}</h2>
    {previous && <Notice kind="warn">{previous}</Notice>}
    <Toggle label="When all matched games close" checked={exit} set={on => { whenClosed(on); accept(false); }}/>
    {!exit && <GameName game={game} set={v => { type(v); accept(false); }}/>}
    <label className="field">Stored profile<select value={slot} onChange={e => { choose(+e.target.value); accept(false); }}>
      {!record && <option disabled value={slot}>Slot {slot} · Missing</option>}
      {review.map(r => <option key={r.slot} value={r.slot}>{title(r.slot)}</option>)}
    </select></label>
    {record && <>
      {record.issue && <Notice kind="warn">{record.issue}</Notice>}
      {slot === 0 ? <p>The primary profile must still match this review when detection starts.</p> : <>
        <h3>Changes from the primary profile</h3>
        <Differences data={record.data} baseline={record.primary}/>
      </>}
      <Toggle disabled={!!record.issue} label={'I reviewed slot ' + slot + ' for automatic switching.'} checked={checked} set={accept}/>
    </>}
    <div className="actions">
      <button className="btn" onClick={cancel}>Cancel</button>
      <button className="btn primary" disabled={disabled || !record || !!record.issue || !checked || !validGameName(key) || (!exit && !key)}
        onClick={() => record && save({ game: key, slot, enabled: original?.enabled ?? true, automatic: true, fingerprint: record.fingerprint })}>Save rule</button>
    </div>
  </>;
}
