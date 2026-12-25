import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowLeft, Blocks, Cable, Check, CircleHelp, Cpu, FolderOpen, Gamepad2, Joystick, Lightbulb, ListRestart, Menu, Redo2, Save, SlidersHorizontal, Undo2, X } from 'lucide-react';
import { BLOCK_SIZE, CLASSIC_SIZE, firmwareText, formatName, withFixedCrc } from './core/block';
import { changesByArea, draft, push, redo, undo, type History, type Snapshot } from './core/draft';
import { type Control, wiring } from './core/wiring';
import { type Session, sameConfig } from './session';
import { LateWrite } from './ui/Overview';
import { Changes } from './ui/Changes';
import { useLive } from './ui/useLive';
import { chartFits } from './core/chart';
import type { Confidence } from './core/schema';
import { Brand } from './ui/Home';
import { Help } from './ui/Help';
import { ToolBoundary } from './ui/ToolBoundary';
import { Library, SaveProfile } from './ui/Profiles';
import { useOperation, type DeviceActions } from './ui/operations';
import { messageOf, Modal, Notice } from './ui/shared';
import { WebHidTransport } from './core/webhid';
import { GameProfiles, useGames } from './ui/Games';
import { Crosshair, FileText, HardDriveDownload, Link2, SlidersVertical, ListOrdered, Stethoscope } from 'lucide-react';
import { throttleFamily } from './core/detents';
import { useMacroDraft } from './ui/useMacroDraft';

const Detents = lazy(() => import('./ui/Detents').then(m => ({ default: m.Detents })));
const Firmware = lazy(() => import('./ui/Firmware').then(m => ({ default: m.Firmware })));
const TLink = lazy(() => import('./ui/TLink').then(m => ({ default: m.TLink })));
const Macros = lazy(() => import('./ui/Macros').then(m => ({ default: m.Macros })));

const Device = lazy(() => import('./ui/Device').then(m => ({ default: m.Device })));
const Chart = lazy(() => import('./ui/Chart').then(m => ({ default: m.Chart })));
const ControlMap = lazy(() => import('./ui/ControlMap').then(m => ({ default: m.ControlMap })));
const Buttons = lazy(() => import('./ui/Buttons').then(m => ({ default: m.Buttons })));
const Axes = lazy(() => import('./ui/Axes').then(m => ({ default: m.Axes })));
const Calibration = lazy(() => import('./ui/Calibration').then(m => ({ default: m.Calibration })));
const Leds = lazy(() => import('./ui/Leds').then(m => ({ default: m.Leds })));
const Live = lazy(() => import('./ui/Live').then(m => ({ default: m.Live })));
const BlockMap = lazy(() => import('./ui/BlockMap').then(m => ({ default: m.BlockMap })));
const Diagnostics = lazy(() => import('./ui/Diagnostics').then(m => ({ default: m.Diagnostics })));
const DeviceReport = lazy(() => import('./ui/DeviceReport').then(m => ({ default: m.DeviceReport })));

const PAGES = [
  { id: 'stick', name: 'Control map', icon: Joystick, group: 'Configure' },
  { id: 'axes', name: 'Axes', icon: SlidersHorizontal },
  { id: 'detents', name: 'Detents', icon: SlidersVertical },
  { id: 'buttons', name: 'Buttons', icon: Gamepad2 },
  { id: 'macros', name: 'Macros', icon: ListOrdered },
  { id: 'leds', name: 'Lighting', icon: Lightbulb },
  { id: 'device', name: 'Device settings', icon: Cpu },
  { id: 'live', name: 'Input monitor', icon: Activity, group: 'Tools' },
  { id: 'report', name: 'Device report', icon: FileText },
  { id: 'link', name: 'T-Link', icon: Link2 },
  { id: 'calibrate', name: 'Calibration', icon: Crosshair },
  { id: 'diagnostics', name: 'Diagnostics', icon: Stethoscope },
  { id: 'firmware', name: 'Firmware', icon: HardDriveDownload },
  { id: 'block', name: 'Block map', icon: Blocks },
  { id: 'games', name: 'Game profiles', icon: ListRestart },
] as const;
export type Page = (typeof PAGES)[number]['id'];
type Dialog = 'review' | 'library' | 'save' | 'help' | 'leave';

export interface Editor {
  block: Uint8Array;
  original: Uint8Array;
  edit: (mutate: (b: Uint8Array) => void, conf?: Confidence, group?: string, onCommit?: () => void) => void;
  controls: Map<number, Control>;
  orientSEM: (slot: number, reverse: boolean) => void;
  go: (page: Page, index?: number) => void;
  index?: number;
}

export function Workspace({ initial, leave }: { initial: Session; leave: () => void }) {
  const [session, setSession] = useState(initial);
  const refresh = useCallback(() => setSession(s => ({ ...s })), []);
  const { run, dialog, busy, active } = useOperation(session, refresh);
  const [history, setHistory] = useState(() => draft(initial.original));
  const { present } = history;
  const { block } = present;
  const controls = useMemo(() => wiring(block, session.productId, session.labels, session.layout),
    [block, session.productId, session.labels, session.layout]);
  const legacy = block.length !== BLOCK_SIZE;
  const available = (id: Page) => {
    switch (id) {
      case 'games': return !legacy && !!window.unleashed && !!session.unit;
      case 'detents': return !legacy && (session.source !== 'device' || throttleFamily(session.productId, session.name));
      case 'leds': return block.length !== CLASSIC_SIZE;
      default: return true;
    }
  };
  const [page, setPage] = useState<Page>(() => {
    const t = new URLSearchParams(location.search).get('tab')?.toLowerCase();
    return PAGES.find(p => p.id === t && available(p.id))?.id ?? 'stick';
  });
  const [index, setIndex] = useState<number>();
  const [open, show] = useState<Dialog | null>(null);
  const [unlocked, unlock] = useState(session.source !== 'device');
  const [pending, ask] = useState<{ snap: Snapshot; onCommit?: () => void } | null>(null);
  const [notice, notify] = useState('');
  const [error, warn] = useState('');
  const [nav, showNav] = useState(false);
  const [saved, markSaved] = useState(session.original);
  const [gone, setGone] = useState(false);
  const lastGroup = useRef({ key: '', at: 0 });
  const count = useMemo(() => changesByArea(session.original, block).reduce((n, g) => n + g.offsets.length, 0), [session.original, block]);
  const bank = useMacroDraft();
  const macroPage = page === 'macros';
  const profileDirty = count > 0 && !sameConfig(saved, block);
  const dirty = profileDirty || bank.dirty;
  const activeHistory = macroPage ? bank.history : history;
  const saveCurrent = () => macroPage ? bank.show('save') : show('save');
  const current = PAGES.find(p => p.id === page)!;
  const close = () => show(null);

  useEffect(() => {
    if (!notice) return;
    const dismiss = () => notify('');
    const timer = setTimeout(dismiss, 5000);
    window.addEventListener('pointerdown', dismiss, { once: true });
    return () => { clearTimeout(timer); window.removeEventListener('pointerdown', dismiss); };
  }, [notice]);

  useEffect(() => {
    if (!dirty && !busy) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, busy]);

  useEffect(() => {
    const t = session.transport;
    if (!(t instanceof WebHidTransport)) return;
    setGone(!t.device.opened);
    const unplug = (e: HIDConnectionEvent) => { if (t.device === e.device) setGone(true); };
    navigator.hid.addEventListener('disconnect', unplug);
    return () => navigator.hid.removeEventListener('disconnect', unplug);
  }, [session.transport]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') showNav(false);
      if (open || pending || dialog || document.querySelector('dialog[open]') || !(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); saveCurrent(); return; }
      if (e.target instanceof HTMLElement && e.target.matches('input,textarea,[contenteditable]')) return;
      if (k === 'z' || k === 'y') {
        e.preventDefault(); lastGroup.current.key = '';
        (macroPage ? bank.step : setHistory)(k === 'y' || e.shiftKey ? redo : undo);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, pending, dialog, macroPage, bank.step]);

  const commit = (next: Snapshot, group?: string) => {
    const time = performance.now();
    const merge = !!group && lastGroup.current.key === group && (group.startsWith('gesture/') || time - lastGroup.current.at < 600);
    lastGroup.current = { key: group || '', at: time };
    setHistory(h => push(h, next, merge)); warn(''); notify('');
  };
  const go = (target: Page, n?: number) => {
    if (active.current || !available(target)) return;
    if (target === 'macros' && n !== undefined) bank.select(n);
    setPage(target); setIndex(n); showNav(false); lastGroup.current.key = '';
    window.scrollTo({ top: 0 });
  };
  const ed: Editor = {
    block, original: session.original, controls, index, go,
    orientSEM(slot, reverse) {
      const verticalSEM = (session.layout?.verticalSEM ?? []).filter(n => n !== slot);
      if (reverse) verticalSEM.push(slot);
      setSession(s => ({ ...s, layout: { ...s.layout, verticalSEM } }));
    },
    edit(mutate, conf = 'verified', group, onCommit) {
      if (active.current || pending) return;
      try {
        const next = block.slice();
        mutate(next);
        if (sameConfig(next, block)) return;
        const snap = { ...present, block: withFixedCrc(next), experimental: present.experimental || legacy || conf === 'static' };
        if ((legacy || conf === 'static') && !unlocked) ask({ snap, onCommit });
        else { commit(snap, group); onCommit?.(); }
      } catch (err) { warn(messageOf(err)); }
    },
  };

  const actions: DeviceActions = {
    run, notify,
    clearMacroBaseline: bank.clearBaseline,
    importProfile(name, data) {
      commit({ block: data, imported: name, experimental: present.experimental }); close();
      notify('Loaded “' + name + '” into the editor.');
    },
    replace(stored, message, retainDraft = false) {
      session.original = stored;
      setSession({ ...session });
      const baseline = draft(stored);
      setHistory(retainDraft ? push(baseline, present) : baseline);
      if (!retainDraft) markSaved(stored);
      lastGroup.current.key = '';
      close(); notify(message); warn('');
    },
  };
  const games = useGames({ session, actions, changed: !!count || bank.dirty, disconnected: gone,
    busy: !!(active.current || pending || open || dialog || nav || bank.dialog),
    load: (name, next) => { commit({ block: next, imported: name }); show('review'); },
  });
  const disconnect = async () => {
    if (active.current) return;
    games.stop();
    await session.transport?.close().catch(() => {});
    leave();
  };
  const leaveLabel = session.source === 'device' ? 'Disconnect' : 'Close workspace';
  const status = gone ? 'Disconnected' : session.source === 'device' ? 'Connected' : session.source === 'demo' ? 'Demo' : 'Offline file';
  const historyStep = (action: (h: History) => History) => { lastGroup.current.key = ''; (macroPage ? bank.step : setHistory)(action); };

  return <div className="unleashed">
    {nav && <button className="nav-cover" aria-label="Close navigation" onClick={() => showNav(false)}/>}
    <aside className={'sidebar ' + (nav ? 'visible' : '')}>
      <Brand/>
      <div className="device-card">
        <div className={'connection src-' + (gone ? 'gone' : session.source)}><i/>{status}</div>
        <b title={session.name}>{session.name}</b><small>Firmware {firmwareText(session.original)} · {formatName(block.length)}</small>
      </div>
      <nav aria-label="Controller tools">
        {PAGES.filter(p => available(p.id)).map(p => <div key={p.id}>
          {'group' in p && <h4>{p.group}</h4>}
          <button aria-current={page === p.id ? 'page' : undefined} onClick={() => go(p.id)}><p.icon/>{p.name}
            {p.id === 'macros' && bank.dirty && <i className="unsaved-dot" aria-label="Unsaved macros"/>}
            {p.id === 'games' && games.armed && <span className="pill ok">On</span>}</button>
        </div>)}
        <button onClick={() => { showNav(false); show('library'); }}><FolderOpen/>Profile library</button>
      </nav>
      <div className="side-end">
        <button onClick={() => { showNav(false); show('help'); }}><CircleHelp/>Help</button>
        <button onClick={() => dirty ? show('leave') : void disconnect()}><ArrowLeft/>{leaveLabel}</button>
      </div>
    </aside>
    <div className="work-area">
      <header className="workspace-bar">
        <button className="icon-btn menu" aria-label="Open navigation" onClick={() => showNav(true)}><Menu/></button>
        <h1>{current.name}</h1>
        <div className="history">
          <button className="icon-btn" title="Undo (Ctrl/⌘ Z)" aria-label="Undo" disabled={!activeHistory.past.length} onClick={() => historyStep(undo)}><Undo2/></button>
          <button className="icon-btn" title="Redo (Ctrl/⌘ Shift Z)" aria-label="Redo" disabled={!activeHistory.future.length} onClick={() => historyStep(redo)}><Redo2/></button>
        </div>
        <button className="btn" onClick={saveCurrent}><Save/>Save<span className="optional">{macroPage ? ' bank' : ' profile'}</span></button>
        {macroPage ? <button className={'btn ' + (bank.different && bank.device ? 'primary' : 'subtle')}
          disabled={!session.transport || gone} onClick={() => bank.show(bank.device && bank.different ? 'write' : 'read')}>
          <Cable/>{bank.device && bank.different ? 'Review' : 'Read'}<span className="optional"> macros</span></button> :
        <button className={'btn ' + (count ? 'primary' : 'subtle')} onClick={() => show('review')} disabled={!count && session.source === 'file'}>
          {count ? <>Review<span className="count">{count} B</span></> : <><Cable/>Check<span className="optional"> device</span></>}
        </button>}
      </header>
      <main className="work-page">
        {gone && <Notice kind="warn">USB disconnected. You can still save edits. <button className="link" onClick={() => show('review')}>Reconnect</button></Notice>}
        {legacy && page === 'stick' && <Notice>{formatName(block.length)} · {block.length} bytes. Support for this generation is experimental. Keep a copy of your original profile.</Notice>}
        <LateWrite session={session}/>
        {session.checked?.ok === false && !gone && <Notice kind="warn">The controller settings need verification. <button className="link" onClick={() => show('review')}>Check now</button></Notice>}
        {session.maskPending && <Notice kind="warn">The firmware section mask is unconfirmed. Save your draft, restart the controller and reconnect before writing.</Notice>}
        {error && <Notice kind="warn">{error} <button className="link" onClick={() => warn('')}>Dismiss</button></Notice>}
        {games.banner}
        <ToolBoundary key={page}>
          <Suspense fallback={<p className="dim" role="status">Opening {current.name}…</p>}>
            {page === 'games' ? <GameProfiles games={games} session={session}/> :
              page === 'firmware' ? <Firmware session={session} changed={!!count || bank.dirty || games.armed}
                actions={actions} after={bank.clearBaseline} calibrate={() => go('calibrate')}/> :
              macroPage ? <Macros bank={bank} ed={ed} session={session} actions={actions}/> :
              <PageView page={page} ed={ed} session={session} actions={actions} changed={!!count}/>}
          </Suspense>
        </ToolBoundary>
      </main>
    </div>
    {notice && <div className="toast" role="status"><Check/>{notice}<button className="icon-btn" aria-label="Dismiss notification" onClick={() => notify('')}><X/></button></div>}
    {open === 'help' && <Help close={close}/>}
    {open === 'library' && <Library session={session} block={block} onClose={close} load={actions.importProfile}/>}
    {open === 'save' && <SaveProfile session={session} block={block} onClose={close} onSaved={msg => { markSaved(block); notify(msg); close(); }}/>}
    {open === 'review' && <Changes session={session} ed={ed} snapshot={present} actions={actions} count={count} close={close}
      discard={() => { commit({ block: session.original.slice() }); close(); notify('Changes discarded. Undo to restore.'); }}/>}
    {open === 'leave' && <Modal title="Unsaved changes" onClose={close}>
      <p>Closing the workspace will discard unsaved {profileDirty && bank.dirty ? 'profile and macro edits' : bank.dirty ? 'macro edits' : 'profile edits'}.</p>
      <div className="actions"><button className="btn" onClick={close}>Keep editing</button>
        <button className="btn risky" onClick={disconnect}>Discard and close</button>
        {profileDirty && <button className="btn primary" onClick={() => show('save')}>Save profile</button>}
        {bank.dirty && <button className="btn primary" onClick={() => { close(); go('macros'); bank.show('save'); }}>Save macros</button>}</div>
    </Modal>}
    {pending && <Modal title="Experimental setting" onClose={() => ask(null)}>
      <Notice kind="warn">This setting comes from analysis of VKB’s software. Its effect hasn’t been confirmed on a controller. A bad setting can cause loss of input or USB access.</Notice>
      <p>Unlock these edits for this session. Writing still requires a separate review and backup.</p>
      <div className="actions"><button className="btn" onClick={() => ask(null)}>Cancel</button>
        <button className="btn risky" onClick={() => { unlock(true); commit(pending.snap); pending.onCommit?.(); ask(null); }}>Unlock and edit</button></div>
    </Modal>}
    {dialog}
  </div>;
}

function PageView({ page, ed, session, actions, changed }: {
  page: Page; ed: Editor; session: Session; actions: DeviceActions; changed: boolean;
}) {
  const live = useLive(['stick', 'axes', 'buttons', 'leds'].includes(page) ? session : null);
  switch (page) {
    case 'stick': return chartFits(ed.controls) && ed.index !== 1 ? <Chart ed={ed} session={session} live={live}/>
      : <ControlMap ed={ed} session={session} actions={actions} live={live}
          diagram={chartFits(ed.controls) ? () => ed.go('stick') : undefined}/>;
    case 'axes': return <Axes ed={ed} live={live}/>;
    case 'detents': return <Detents ed={ed} session={session}/>;
    case 'buttons': return <Buttons ed={ed} live={live}/>;
    case 'leds': return <Leds ed={ed} live={live} session={session} actions={actions}/>;
    case 'device': return <Device ed={ed} session={session}/>;
    case 'live': return <Live ed={ed} session={session}/>;
    case 'report': return <DeviceReport ed={ed} session={session}/>;
    case 'link': return <TLink ed={ed} session={session} actions={actions}/>;
    case 'calibrate': return <Calibration session={session} actions={actions} changed={changed}/>;
    case 'diagnostics': return <Diagnostics session={session} actions={actions} ed={ed}/>;
    case 'block': return <BlockMap ed={ed}/>;
  }
}
