import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowLeft, Gauge, Blocks, ChevronsUpDown, Cable, Check, CircleHelp, Cpu, FolderOpen, Gamepad2, Joystick, Lightbulb, ListRestart, Menu, Save, SlidersHorizontal, X } from 'lucide-react';
import { activeRestriction, observeSlot } from './core/activeSlot';
import { BLOCK_SIZE, firmwareWord, firmwareText, formatName, withFixedCrc } from './core/block';
import { changesByArea, draft, push, type Snapshot } from './core/draft';
import { type Control, wiring } from './core/wiring';
import { download, pendingOperation, slug, type Session, sameConfig } from './session';
import { LateWrite } from './ui/Overview';
import { Changes } from './ui/Changes';
import { useLive } from './ui/useLive';
import { loadNames } from './core/controlNames';
import { chartFits } from './core/chart';
import { loadParts, rememberParts, type GladiatorParts } from './core/gladiator';
import { pairedGrip } from './core/gladiatorPair';
import type { Confidence } from './core/schema';
import type { OpenWorkspace, WorkspaceStatus } from './ui/WorkspaceList';
import { Brand } from './ui/Home';
import { Help, useHelpKey } from './ui/Help';
import { workspaceHelp } from './core/helpTopics';
import { ToolBoundary } from './ui/ToolBoundary';
import { Library, SaveProfile } from './ui/Profiles';
import { useOperation, type DeviceActions } from './ui/operations';
import { messageOf, Modal, Notice } from './ui/shared';
import { WebHidTransport } from './core/webhid';
import { GameProfiles, useGames } from './ui/Games';
import { Crosshair, NotebookText, FileText, HardDriveDownload, Link2, Network, SlidersVertical, ListOrdered, Stethoscope } from 'lucide-react';
import { throttleFamily } from './core/detents';
import { HistoryButtons, useEditorKeys, type Step } from './ui/EditorTools';
import { legacyMacroProfile } from './core/macros';
import { useMacroDraft } from './ui/useMacroDraft';
import { useBindingDraft } from './ui/useBindingDraft';

const BindingSheets = lazy(() => import('./ui/BindingSheets').then(m => ({ default: m.BindingSheets })));
const Detents = lazy(() => import('./ui/Detents').then(m => ({ default: m.Detents })));
const Firmware = lazy(() => import('./ui/Firmware').then(m => ({ default: m.Firmware })));
const ZLink = lazy(() => import('./ui/ZLink').then(m => ({ default: m.ZLink })));
const TLink = lazy(() => import('./ui/TLink').then(m => ({ default: m.TLink })));
const Macros = lazy(() => import('./ui/Macros').then(m => ({ default: m.Macros })));

const Device = lazy(() => import('./ui/Device').then(m => ({ default: m.Device })));
const Chart = lazy(() => import('./ui/Chart').then(m => ({ default: m.Chart })));
const ControlMap = lazy(() => import('./ui/ControlMap').then(m => ({ default: m.ControlMap })));
const Buttons = lazy(() => import('./ui/Buttons').then(m => ({ default: m.Buttons })));
const Axes = lazy(() => import('./ui/Axes').then(m => ({ default: m.Axes })));
const QuickSetup = lazy(() => import('./ui/QuickSetup').then(m => ({ default: m.QuickSetup })));
const Calibration = lazy(() => import('./ui/Calibration').then(m => ({ default: m.Calibration })));
const Leds = lazy(() => import('./ui/Leds').then(m => ({ default: m.Leds })));
const Live = lazy(() => import('./ui/Live').then(m => ({ default: m.Live })));
const BlockMap = lazy(() => import('./ui/BlockMap').then(m => ({ default: m.BlockMap })));
const Diagnostics = lazy(() => import('./ui/Diagnostics').then(m => ({ default: m.Diagnostics })));
const ControlNames = lazy(() => import('./ui/ControlNames').then(m => ({ default: m.ControlNames })));
const DeviceReport = lazy(() => import('./ui/DeviceReport').then(m => ({ default: m.DeviceReport })));

const PAGES = [
  { id: 'stick', name: 'Control map', icon: Joystick, group: 'Configure' },
  { id: 'setup', name: 'Quick setup', icon: Gauge },
  { id: 'axes', name: 'Axes', icon: SlidersHorizontal },
  { id: 'detents', name: 'Detents', icon: SlidersVertical },
  { id: 'buttons', name: 'Buttons', icon: Gamepad2 },
  { id: 'macros', name: 'Macros', icon: ListOrdered },
  { id: 'leds', name: 'Lighting', icon: Lightbulb },
  { id: 'device', name: 'Device settings', icon: Cpu },
  { id: 'live', name: 'Input monitor', icon: Activity, group: 'Tools' },
  { id: 'report', name: 'Device report', icon: FileText },
  { id: 'bindings', name: 'Binding sheets', icon: NotebookText },
  { id: 'link', name: 'T-Link', icon: Link2 },
  { id: 'zlink', name: 'Z-Link', icon: Network },
  { id: 'calibrate', name: 'Calibration', icon: Crosshair },
  { id: 'diagnostics', name: 'Diagnostics', icon: Stethoscope },
  { id: 'firmware', name: 'Firmware', icon: HardDriveDownload },
  { id: 'block', name: 'Block map', icon: Blocks },
  { id: 'games', name: 'Game profiles', icon: ListRestart },
] as const;
export type Page = (typeof PAGES)[number]['id'];
type Dialog = 'review' | 'library' | 'save' | 'help' | 'leave' | 'names';

type EditorSelection = { tab?: number; record?: number };
export interface Editor {
  workspace: string;
  block: Uint8Array;
  original: Uint8Array;
  edit: (mutate: (b: Uint8Array) => void, conf?: Confidence, group?: string, onCommit?: () => void) => void;
  controls: Map<number, Control>;
  rename: (line: number) => void;
  setGladiator: (parts: GladiatorParts) => boolean;
  orientSEM: (slot: number, reverse: boolean) => void;
  go: (page: Page, index?: number, selection?: EditorSelection) => void;
  selection?: EditorSelection;
  index?: number;
}

interface WorkspaceProps {
  id: number;
  initial: Session;
  workspaces: OpenWorkspace[];
  visible: boolean;
  attention: boolean;
  pauseGames: boolean;
  updates?: () => void;
  hasUpdate: boolean;
  onStatus: (id: number, status: WorkspaceStatus) => void;
  switchController: () => void;
  leave: () => void;
}

export function Workspace({ id, initial, workspaces, visible, attention, pauseGames, updates, hasUpdate, onStatus, switchController, leave }: WorkspaceProps) {
  const namesKey = initial.unit && initial.source + ':' + initial.unit;
  const [session, setSession] = useState(() => {
    const gladiator = loadParts(namesKey);
    return gladiator ? { ...initial, layout: { ...initial.layout, gladiator } } : initial;
  });
  const refresh = useCallback(() => setSession(s => ({ ...s })), []);
  const { run, dialog, busy, active, attention: operationAlert } = useOperation(session, refresh, visible ? undefined : session.name + ' · #' + id);
  const [history, setHistory] = useState(() => draft(initial.original));
  const { present } = history;
  const { block } = present;
  const setGladiator = useCallback((gladiator: GladiatorParts) => {
    setSession(s => ({ ...s, layout: { ...s.layout, gladiator } }));
    return !namesKey || rememberParts(namesKey, gladiator);
  }, [namesKey]);
  const [nameLine, selectName] = useState(1);
  const [namesState, setNamesState] = useState(namesKey ? 'loading' : 'temporary');
  useEffect(() => {
    if (!namesKey) return;
    let current = true;
    loadNames(namesKey).then(names => {
      if (!current) return;
      if (names.size) setSession(s => ({ ...s, names }));
      setNamesState('loaded');
    }).catch(() => { if (current) setNamesState('failed'); });
    return () => { current = false; };
  }, [namesKey]);
  const controls = useMemo(() => wiring(block, session.productId, session.labels, session.layout, session.names),
    [block, session.productId, session.labels, session.layout, session.names]);
  const legacy = block.length !== BLOCK_SIZE;
  const available = (id: Page) => {
    switch (id) {
      case 'games': return !legacy && !!window.unleashed && !!session.unit;
      case 'detents': return !legacy && (session.source !== 'device' || throttleFamily(session.productId, session.name));
      default: return true;
    }
  };
  const [page, setPage] = useState<Page>(() => {
    const t = new URLSearchParams(location.search).get('tab')?.toLowerCase();
    return PAGES.find(p => p.id === t && available(p.id))?.id ?? 'stick';
  });
  const [index, setIndex] = useState<number>();
  const [selection, setSelection] = useState<EditorSelection>();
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
  const bank = useMacroDraft(undefined, legacyMacroProfile(session.original));
  const bindings = useBindingDraft();
  const sheetPage = page === 'bindings';
  const macroPage = page === 'macros';
  const profileDirty = count > 0 && !sameConfig(saved, block);
  const dirty = profileDirty || bank.dirty || bindings.dirty;
  const activeHistory = sheetPage ? bindings.history : macroPage ? bank.history : history;
  const saveCurrent = () => sheetPage ? bindings.show('save') : macroPage ? bank.show('save') : show('save');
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
    const t = session.transport;
    if (!(t instanceof WebHidTransport)) return;
    setGone(!t.connected);
    const lost = () => setGone(true);
    t.ended.addEventListener('abort', lost);
    return () => t.ended.removeEventListener('abort', lost);
  }, [session.transport]);

  const slotWarning = activeRestriction(session.transport);
  useEffect(() => {
    const t = session.transport;
    if (t && !legacy && firmwareWord(session.original) > 0x219e && (session.source === 'device' || session.capability?.slots))
      return observeSlot(t, () => { if (!active.current) refresh(); });
  }, [session.transport, session.original, session.capability?.slots, session.source, legacy, refresh]);

  const commit = (next: Snapshot, group?: string) => {
    const time = performance.now();
    const merge = !!group && lastGroup.current.key === group && (group.startsWith('gesture/') || time - lastGroup.current.at < 600);
    lastGroup.current = { key: group || '', at: time };
    setHistory(h => push(h, next, merge)); warn(''); notify('');
  };
  const go = (target: Page, n?: number, detail?: EditorSelection) => {
    if (active.current || !available(target)) return;
    if (target === 'macros' && n !== undefined) bank.select(n);
    setPage(target); setIndex(n); setSelection(detail); showNav(false); lastGroup.current.key = '';
    window.scrollTo({ top: 0 });
  };
  const ed: Editor = {
    workspace: session.name + ' · #' + id, block, original: session.original, controls, index, selection, go,
    rename(line) { selectName(line); show('names'); },
    setGladiator,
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
    busy: !!(pauseGames || active.current || pending || open || dialog || nav || bank.dialog || bindings.dialog),
    load: (name, next) => { commit({ block: next, imported: name }); show('review'); },
  });
  // Keep input and handedness tied to the last read, even while a different
  // configuration is staged in the editor. Hidden workspaces retain their sheets.
  const stage = (expected: Uint8Array, next: Uint8Array) => {
    if (expected !== block || active.current || pending || gone || session.unverifiedRead) return false;
    ed.edit(b => b.set(next));
    return true;
  };
  const pairTools = useRef({ go, bindings, block, controls, stage });
  pairTools.current = { go, bindings, block, controls, stage };
  const gladiator = useMemo<WorkspaceStatus['gladiator']>(() => {
    const grip = pairedGrip(session.original, session.productId);
    if (!grip) return;
    return { ...grip, refresh, setGladiator, stage: (before, after) => pairTools.current.stage(before, after),
      sheet: () => pairTools.current.bindings.sheet,
      diagram: () => ({ block: pairTools.current.block, controls: pairTools.current.controls,
        dirty: pairTools.current.bindings.dirty, apply: next => pairTools.current.bindings.edit(next) }),
      jump: (target, n) => pairTools.current.go(target, n) };
  }, [session.original, session.productId, refresh, setGladiator]);
  const profileChanged = count > 0;
  useEffect(() => {
    onStatus(id, { session, gladiator, dirty, gone, busy, profileChanged, games: legacy ? undefined : games.control, armed: games.armed, gameStatus: games.summary, attention: games.attention || operationAlert });
  }, [id, session, gladiator, dirty, gone, busy, profileChanged, legacy, games.control, games.armed, games.summary, games.attention, operationAlert, onStatus]);
  const disconnect = async () => {
    if (active.current) return;
    games.stop();
    await session.transport?.close().catch(() => {});
    leave();
  };
  const leaveLabel = session.source === 'device' ? 'Disconnect' : 'Close workspace';
  const status = gone ? 'Disconnected' : session.source === 'device' ? 'Connected' : session.source === 'demo' ? 'Demo' : 'Offline file';
  const historyStep: Step = sheetPage ? bindings.step : action => { lastGroup.current.key = ''; (macroPage ? bank.step : setHistory)(action); };

  useEditorKeys({ guard: dirty || busy, save: saveCurrent, step: historyStep, busy: !visible || !!(open || pending || dialog),
    escape: () => showNav(false) });

  const openHelp = () => { showNav(false); show('help'); };
  useHelpKey(visible && !busy && !open && !dialog && !pauseGames, openHelp);

  if (!visible) return dialog;
  return <div className="unleashed">
    {nav && <button className="nav-cover" aria-label="Close navigation" onClick={() => showNav(false)}/>}
    <aside className={'sidebar ' + (nav ? 'visible' : '')}>
      <Brand/>
      <button className="device-card" aria-label="Switch controller" aria-haspopup="dialog"
        onClick={() => { showNav(false); switchController(); }} title="Switch controller or open another workspace">
        <span className="device-line"><span className={'connection src-' + (gone ? 'gone' : session.source)}><i/>{status}</span>
          <span>#{id}</span><span className={attention ? 'pill warn' : 'switch-label'}>{attention ? 'Check' : 'Switch'}</span><ChevronsUpDown/></span>
        <b title={session.name}>{session.name}</b><small>Firmware {firmwareText(session.original)} · {formatName(block.length)}</small>
      </button>
      <nav aria-label="Controller tools">
        {PAGES.filter(p => available(p.id)).map(p => <div key={p.id}>
          {'group' in p && <h4>{p.group}</h4>}
          <button aria-current={page === p.id ? 'page' : undefined} onClick={() => go(p.id)}><p.icon/>{p.name}
            {p.id === 'bindings' && bindings.dirty && <i className="unsaved-dot" aria-label="Unsaved bindings"/>}
            {p.id === 'macros' && bank.dirty && <i className="unsaved-dot" aria-label="Unsaved macros"/>}
            {p.id === 'games' && games.armed && <span className="pill ok">On</span>}</button>
        </div>)}
        <button onClick={() => { showNav(false); show('library'); }}><FolderOpen/>Profile library</button>
      </nav>
      <div className="side-end">
        {updates && <button onClick={() => { showNav(false); updates(); }}><HardDriveDownload/>App updates
          {hasUpdate && <span className="pill ok">New</span>}</button>}
        <button onClick={openHelp} title="Help (F1)" disabled={busy}><CircleHelp/>Help</button>
        <button onClick={() => { showNav(false); if (dirty) show('leave'); else void disconnect(); }}><ArrowLeft/>{leaveLabel}</button>
      </div>
    </aside>
    <div className="work-area">
      <header className="workspace-bar">
        <button className="icon-btn menu" aria-label="Open navigation" onClick={() => showNav(true)}><Menu/></button>
        <h1>{current.name}</h1>
        <HistoryButtons history={activeHistory} step={historyStep}/>
        <button className="btn" aria-label={sheetPage ? 'Save sheet' : macroPage ? 'Save bank' : 'Save profile'} onClick={saveCurrent}><Save/>Save<span className="optional">{sheetPage ? ' sheet' : macroPage ? ' bank' : ' profile'}</span></button>
        {sheetPage ? <button className="btn subtle" onClick={() => bindings.show('library')}><FolderOpen/>Sheets</button> :
        macroPage ? <button className={'btn ' + (bank.different && bank.device ? 'primary' : 'subtle')}
          disabled={!session.transport || gone} onClick={() => bank.show(bank.device && bank.different ? 'write' : 'read')}>
          <Cable/>{bank.device && bank.different ? 'Review' : 'Read'}<span className="optional"> macros</span></button> :
        <button className={'btn ' + (count ? 'primary' : 'subtle')} onClick={() => show('review')} disabled={!count && session.source === 'file'}>
          {count ? <>Review<span className="count">{count} B</span></> : <><Cable/>Check<span className="optional"> device</span></>}
        </button>}
      </header>
      <main className="work-page">
        {session.unverifiedRead && <Notice kind="warn">Unverified legacy read. This offline copy has a recalculated checksum. Verify settings independently before using an export.{' '}
          <button className="link" onClick={() => download(slug(session.name) + '-unverified-read.bin', session.unverifiedRead!)}>Save original read</button>
        </Notice>}
        {session.calibrationPending && !busy && page !== 'calibrate' && <Notice kind="warn">{pendingOperation(session)}</Notice>}
        {gone && !session.calibrationPending && <Notice kind="warn">USB disconnected. You can still save edits. <button className="link" onClick={() => show('review')}>Reconnect</button></Notice>}
        {legacy && page === 'stick' && <Notice>{formatName(block.length)} · {block.length} bytes. Support for this generation is experimental. Keep a copy of your original profile.</Notice>}
        <LateWrite session={session}/>
        {session.checked?.ok === false && !gone && !session.calibrationPending && <Notice kind="warn">The controller settings need verification. <button className="link" onClick={() => show('review')}>Check now</button></Notice>}
        {slotWarning && <Notice kind="warn">{slotWarning} {page !== 'diagnostics' &&
          <button className="link" onClick={() => go('diagnostics')}>Open Diagnostics</button>}</Notice>}
        {session.maskPending && <Notice kind="warn">The firmware section mask is unconfirmed. Save your draft, restart the controller and reconnect before writing.</Notice>}
        {error && <Notice kind="warn">{error} <button className="link" onClick={() => warn('')}>Dismiss</button></Notice>}
        {games.banner}
        <ToolBoundary key={page}>
          <Suspense fallback={<p className="dim" role="status">Opening {current.name}…</p>}>
            {page === 'games' ? <GameProfiles games={games} session={session}/> :
              page === 'setup' ? <QuickSetup ed={ed} session={session} active={visible && !gone}/> :
              page === 'firmware' ? <Firmware session={session} changed={!!count || bank.dirty || games.armed}
                actions={actions} after={bank.clearBaseline} calibrate={() => go('calibrate')}/> :
              page === 'calibrate' ? <Calibration session={session} actions={actions} changed={!!count}
                stopWatching={games.armed ? games.stop : undefined}
                saveMacros={bank.dirty ? () => { go('macros'); bank.show('save'); } : undefined}/> :
              sheetPage ? <BindingSheets draft={bindings} session={session} ed={ed}/> :
              macroPage ? <Macros bank={bank} ed={ed} session={session} actions={actions}/> :
              <PageView page={page} workspaces={workspaces} ed={ed} session={session} actions={actions} changed={!!count}/>}
          </Suspense>
        </ToolBoundary>
      </main>
    </div>
    {notice && <div className="toast" role="status"><Check/>{notice}<button className="icon-btn" aria-label="Dismiss notification" onClick={() => notify('')}><X/></button></div>}
    {open === 'help' && <Help close={close} start={workspaceHelp[page]}/>}
    {open === 'names' && <ToolBoundary close={close}>
      <Suspense fallback={<Modal title="Control names" onClose={close}><p>Opening names…</p></Modal>}>
        {namesState === 'loading' ? <Modal title="Control names" onClose={close}><p>Reading saved names…</p></Modal> :
          <ControlNames session={session} block={block} line={nameLine}
            storageKey={namesState === 'loaded' ? namesKey : undefined} storageFailed={namesState === 'failed'}
            close={close} apply={names => {
              setSession(s => ({ ...s, names })); close();
              notify(namesState === 'loaded' ? 'Control names saved locally.' : 'Control names applied to this workspace.');
            }}/>}
      </Suspense>
    </ToolBoundary>}
    {open === 'library' && <Library session={session} block={block} onClose={close} load={actions.importProfile}/>}
    {open === 'save' && <SaveProfile session={session} block={block} onClose={close} onSaved={msg => { markSaved(block); notify(msg); close(); }}/>}
    {open === 'review' && <Changes session={session} ed={ed} snapshot={present} actions={actions} count={count} close={close}
      discard={() => { commit({ block: session.original.slice() }); close(); notify('Changes discarded. Undo to restore.'); }}/>}
    {open === 'leave' && <Modal title="Unsaved changes" onClose={close}>
      <p>Closing the workspace will discard unsaved {[profileDirty && 'profile', bank.dirty && 'macro', bindings.dirty && 'binding sheet'].filter(Boolean).join(' and ')} edits.</p>
      <div className="actions"><button className="btn" onClick={close}>Keep editing</button>
        <button className="btn risky" onClick={disconnect}>Discard and close</button>
        {profileDirty && <button className="btn primary" onClick={() => show('save')}>Save profile</button>}
        {bindings.dirty && <button className="btn primary" onClick={() => { close(); go('bindings'); bindings.show('save'); }}>Save sheet</button>}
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

function PageView({ page, ed, session, actions, changed, workspaces }: {
  workspaces: OpenWorkspace[];
  page: Page; ed: Editor; session: Session; actions: DeviceActions; changed: boolean;
}) {
  const live = useLive(['stick', 'axes', 'buttons', 'leds'].includes(page) ? session : null, 0, page === 'buttons' ? 'buttons' : 'editor');
  switch (page) {
    case 'stick': return chartFits(ed.controls) && ed.index !== 1 ? <Chart ed={ed} session={session} live={live}/>
      : <ControlMap ed={ed} session={session} actions={actions} live={live}
          diagram={chartFits(ed.controls) ? () => ed.go('stick') : undefined}/>;
    case 'axes': return <Axes ed={ed} live={live} transport={session.transport}/>;
    case 'detents': return <Detents ed={ed} session={session}/>;
    case 'buttons': return <Buttons ed={ed} live={activeRestriction(session.transport) ? null : live}/>;
    case 'leds': return <Leds ed={ed} live={live} session={session} actions={actions}/>;
    case 'device': return <Device ed={ed} session={session}/>;
    case 'live': return <Live ed={ed} session={session}/>;
    case 'report': return <DeviceReport ed={ed} session={session}/>;
    case 'zlink': return <ZLink workspaces={workspaces} ed={ed} session={session} actions={actions} changed={changed}/>;
    case 'link': return <TLink workspaces={workspaces} ed={ed} session={session} actions={actions} changed={changed}/>;
    case 'diagnostics': return <Diagnostics session={session} actions={actions} ed={ed}/>;
    case 'block': return <BlockMap ed={ed}/>;
  }
}
