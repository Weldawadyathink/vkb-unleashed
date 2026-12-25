import { Component, lazy, Suspense, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowLeft, ArrowRight, Blocks, Cable, Check, CircleHelp, Cpu, FolderOpen, Gamepad2, Joystick, Lightbulb, ListRestart, Menu, Redo2, Save, SlidersHorizontal, Undo2, X } from 'lucide-react';
import { firmwareText, readProfile, withFixedCrc } from './core/block';
import { changesByArea, draft, push, redo, undo, type History, type Snapshot } from './core/draft';
import { type Control, wiring } from './core/wiring';
import { type Session, connectDemo, connectDevice, openFile, sameConfig } from './session';
import { LateWrite, Overview } from './ui/Overview';
import { Changes } from './ui/Changes';
import { useLive } from './ui/useLive';
import { chartFits } from './core/chart';
import type { Confidence } from './core/schema';
import { Brand, Home } from './ui/Home';
import { Library, SaveProfile } from './ui/Profiles';
import { useOperation, type DeviceActions } from './ui/operations';
import { messageOf, Modal, Notice, REPO } from './ui/shared';
import { WebHidTransport } from './core/webhid';
import { GameProfiles, useGames } from './ui/Games';
import { Crosshair, HardDriveDownload, Link2, SlidersVertical, ListOrdered, Stethoscope } from 'lucide-react';
import { throttleFamily } from './core/detents';
import { useMacroDraft } from './ui/useMacroDraft';

const Detents = lazy(() => import('./ui/Detents').then(m => ({ default: m.Detents })));
const TesterHome = lazy(() => import('./ui/Tester').then(m => ({ default: m.TesterHome })));
const Firmware = lazy(() => import('./ui/Firmware').then(m => ({ default: m.Firmware })));
const Recovery = lazy(() => import('./ui/Firmware').then(m => ({ default: m.FirmwareRecovery })));
const TLink = lazy(() => import('./ui/TLink').then(m => ({ default: m.TLink })));
const Macros = lazy(() => import('./ui/Macros').then(m => ({ default: m.Macros })));

const Device = lazy(() => import('./ui/Device').then(m => ({ default: m.Device })));
const Chart = lazy(() => import('./ui/Chart').then(m => ({ default: m.Chart })));
const Buttons = lazy(() => import('./ui/Buttons').then(m => ({ default: m.Buttons })));
const Axes = lazy(() => import('./ui/Axes').then(m => ({ default: m.Axes })));
const Calibration = lazy(() => import('./ui/Calibration').then(m => ({ default: m.Calibration })));
const Leds = lazy(() => import('./ui/Leds').then(m => ({ default: m.Leds })));
const Live = lazy(() => import('./ui/Live').then(m => ({ default: m.Live })));
const BlockMap = lazy(() => import('./ui/BlockMap').then(m => ({ default: m.BlockMap })));
const Diagnostics = lazy(() => import('./ui/Diagnostics').then(m => ({ default: m.Diagnostics })));

// A browser may still have a session open after a new deployment removed its chunks.
// Keep the draft, history, and profile export available if a single tool fails to load.
class ToolBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <Notice kind="warn">This tool couldn’t open. Your settings are still in the workspace. Save your profile before reloading the application.</Notice>;
  }
}

const PAGES = [
  { id: 'stick', name: 'Control map', icon: Joystick, group: 'Configure' },
  { id: 'axes', name: 'Axes', icon: SlidersHorizontal },
  { id: 'detents', name: 'Detents', icon: SlidersVertical },
  { id: 'buttons', name: 'Buttons', icon: Gamepad2 },
  { id: 'macros', name: 'Macros', icon: ListOrdered },
  { id: 'leds', name: 'Lighting', icon: Lightbulb },
  { id: 'device', name: 'Device settings', icon: Cpu },
  { id: 'live', name: 'Input monitor', icon: Activity, group: 'Tools' },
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
  go: (page: Page, index?: number) => void;
  index?: number;
}

function Help({ close }: { close: () => void }) {
  return <Modal title="Getting started" onClose={close} wide>
    <h3>Connect a controller</h3>
    <p>Plug it directly into USB. Close other configuration utilities, then select <b>Connect controller</b> and choose your device. On the web, use Chrome or Edge on a desktop computer over HTTPS or localhost.</p>
    <p>VKB Unleashed reads the device first. Edits stay local until you review and write them. After a restart you may need to choose the same unit again.</p>
    <h3>Hardware coverage</h3>
    <p>Configuration uses the 4,096-byte NJoy32 XT2 format. The original project tested Gladiator EVO R and Omni L on firmware 2.20.C. Other XT2 devices can use the tables when their configuration passes the checks. Experimental settings require confirmation on real hardware.</p>
    <h3>Linux USB access</h3>
    <p>On a desktop with systemd-logind, add this line to <code>/etc/udev/rules.d/70-vkb.rules</code> with administrator access. Reload the rules, then reconnect the device.</p>
    <pre>SUBSYSTEM=="hidraw", ATTRS{'{idVendor}'}=="231d", TAG+="uaccess"</pre>
    <p>For optional USB labels and slot information, the separate rule below grants the active local user raw access to VKB USB devices.</p>
    <pre>SUBSYSTEM=="usb", ENV{'{DEVTYPE}'}=="usb_device", ATTR{'{idVendor}'}=="231d", TAG+="uaccess"</pre>
    <pre>sudo udevadm control --reload-rules</pre>
    <h3>Profiles and backups</h3>
    <p>Keep a .cfg copy of the original settings. The library, including automatic recovery copies, stays on this computer. Your browser and the desktop app have separate libraries.</p>
    <div className="row">
      <a className="btn" href="https://weldawadyathink.github.io/vkb-unleashed/guide/guide.html" rel="noreferrer" target="_blank">Pilot’s guide</a>
      <a className="btn" href={REPO + '/issues'} rel="noreferrer" target="_blank">Report an issue</a>
    </div>
  </Modal>;
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [modal, show] = useState<'library' | 'help' | 'recovery' | 'tester' | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const starting = useRef(false);

  async function start(make: () => Promise<Session | null>, message: string) {
    if (starting.current) return;
    starting.current = true;
    setError(''); setBusy(message);
    try {
      const s = await make();
      if (s) { show(null); setSession(s); }
    } catch (e) { setError(messageOf(e)); }
    finally { setBusy(''); starting.current = false; }
  }

  const demo = () => start(() => connectDemo(new URLSearchParams(location.search).has('forget')), 'Opening demo…');
  const file = (name: string, data: Uint8Array) => start(async () => openFile(name, data), 'Opening profile…');
  useEffect(() => { if (new URLSearchParams(location.search).has('demo')) void demo(); }, []);

  useEffect(() => {
    // Prevent an accidental drop from navigating away with a controller open.
    const prevent = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const dropped = (e: DragEvent) => {
      prevent(e);
      if (session || modal || !e.dataTransfer?.files.length) return;
      const f = e.dataTransfer.files[0];
      void start(async () => openFile(f.name, await readProfile(f)), 'Opening profile…');
    };
    window.addEventListener('dragover', prevent); window.addEventListener('drop', dropped);
    return () => { window.removeEventListener('dragover', prevent); window.removeEventListener('drop', dropped); };
  }, [session, modal]);

  if (session) return <Workspace initial={session} leave={() => setSession(null)}/>;
  if (modal === 'tester') return <ToolBoundary><Suspense fallback={<p role="status">Opening controller tester…</p>}>
    <TesterHome close={() => show(null)}/>
  </Suspense></ToolBoundary>;
  return <>
    <Home connect={device => start(() => connectDevice(device), 'Reading device…')} demo={demo} file={file}
      tester={() => { show('tester'); window.scrollTo(0, 0); }}
      library={() => show('library')} recovery={() => show('recovery')} help={() => show('help')} busy={busy} error={error} setError={setError}/>
    {modal === 'library' && <Library onClose={() => show(null)} load={file}/>}
    {modal === 'recovery' && <ToolBoundary><Suspense fallback={<p role="status">Opening recovery…</p>}>
      <Recovery close={() => show(null)}/>
    </Suspense></ToolBoundary>}
    {modal === 'help' && <Help close={() => show(null)}/>}
  </>;
}

function Workspace({ initial, leave }: { initial: Session; leave: () => void }) {
  const [session, setSession] = useState(initial);
  const refresh = useCallback(() => setSession(s => ({ ...s })), []);
  const { run, dialog, busy, active } = useOperation(session, refresh);
  const [history, setHistory] = useState(() => draft(initial.original));
  const { present } = history;
  const { block } = present;
  const controls = useMemo(() => wiring(block, session.productId, session.labels), [block, session.productId, session.labels]);
  const [page, setPage] = useState<Page>(() => {
    const t = new URLSearchParams(location.search).get('tab')?.toLowerCase();
    return PAGES.find(p => p.id === t && (p.id !== 'games' || window.unleashed && session.unit))?.id ?? (chartFits(controls) ? 'stick' : 'device');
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
    if (active.current) return;
    if (target === 'macros' && n !== undefined) bank.select(n);
    setPage(target); setIndex(n); showNav(false); lastGroup.current.key = '';
    window.scrollTo({ top: 0 });
  };
  const ed: Editor = {
    block, original: session.original, controls, index, go,
    edit(mutate, conf = 'verified', group, onCommit) {
      if (active.current || pending) return;
      try {
        const next = block.slice();
        mutate(next);
        if (sameConfig(next, block)) return;
        const snap = { ...present, block: withFixedCrc(next), experimental: present.experimental || conf === 'static' };
        if (conf === 'static' && !unlocked) ask({ snap, onCommit });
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
        <b title={session.name}>{session.name}</b><small>Firmware {firmwareText(session.original)}</small>
      </div>
      <nav aria-label="Controller tools">
        {PAGES.filter(p => (p.id !== 'games' || window.unleashed && session.unit) &&
          (p.id !== 'detents' || session.source !== 'device' || throttleFamily(session.productId, session.name))).map(p => <div key={p.id}>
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
    case 'stick': return chartFits(ed.controls) ? <Chart ed={ed} session={session} live={live}/>
      : <><Overview ed={ed} session={session}/><button className="btn" onClick={() => ed.go('buttons')}>Explore button assignments<ArrowRight/></button></>;
    case 'axes': return <Axes ed={ed} live={live}/>;
    case 'detents': return <Detents ed={ed} session={session}/>;
    case 'buttons': return <Buttons ed={ed} live={live}/>;
    case 'leds': return <Leds ed={ed} live={live} session={session} actions={actions}/>;
    case 'device': return <Device ed={ed} session={session}/>;
    case 'live': return <Live ed={ed} session={session}/>;
    case 'link': return <TLink ed={ed} session={session} actions={actions}/>;
    case 'calibrate': return <Calibration session={session} actions={actions} changed={changed}/>;
    case 'diagnostics': return <Diagnostics session={session} actions={actions} ed={ed}/>;
    case 'block': return <BlockMap ed={ed}/>;
  }
}
