import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { BLOCK_SIZE, firmwareText, formatName, isPairFile, isProfileSize, readProfile } from './core/block';
import { pickController, WebHidTransport } from './core/webhid';
import { demoKey, type DemoKey } from './core/demoCatalog';
import type { GripFormat } from './ui/ConnectGrips';
import type { Hand, OfflinePair } from './core/gladiatorPair';
import type { LibraryDrop } from './core/dropped';
import type { DetentFile } from './core/detentBank';
import type { MacroSource } from './ui/useMacroDraft';
import type { LegacyCapture, Session } from './session';
import type { V20Connection } from './ui/V20Write';
import type { NgPair } from './core/v20';
import type { Capability } from './core/metadata';
import { Help, useHelpKey } from './ui/Help';
import { Home } from './ui/Home';
import { pairedSources, WorkspaceList, type OpenWorkspace, type WorkspaceStatus, type WorkspaceItem } from './ui/WorkspaceList';
import { messageOf, Modal } from './ui/shared';
import { ToolBoundary } from './ui/ToolBoundary';

export type { Editor, Page } from './Workspace';

const AppUpdates = lazy(() => import('./ui/AppUpdates').then(m => ({ default: m.AppUpdates })));
const Collection = lazy(() => import('./ui/Collection').then(m => ({ default: m.Collection })));
const Library = lazy(() => import('./ui/Profiles').then(m => ({ default: m.Library })));
const V20Copies = lazy(() => import('./ui/V20Library').then(m => ({ default: m.V20Copies })));
const DetentDatabase = lazy(() => import('./ui/DetentDatabase').then(m => ({ default: m.DetentDatabase })));
const MacroHome = lazy(() => import('./ui/MacroHome').then(m => ({ default: m.MacroHome })));
const TesterHome = lazy(() => import('./ui/Tester').then(m => ({ default: m.TesterHome })));
const V20 = lazy(() => import('./ui/V20').then(m => ({ default: m.V20 })));
const V20Editor = lazy(() => import('./ui/V20').then(m => ({ default: m.V20Editor })));
const ConnectGrips = lazy(() => import('./ui/ConnectGrips'));
const DualSticks = lazy(() => import('./ui/DualSticks'));
const GameGroup = lazy(() => import('./ui/GameGroup').then(m => ({ default: m.GameGroup })));
const FirmwareCheck = lazy(() => import('./ui/FirmwareCheck'));
const Recovery = lazy(() => import('./ui/Firmware').then(m => ({ default: m.FirmwareRecovery })));

type Opened = OpenWorkspace & { Workspace: typeof import('./Workspace').Workspace };
type V20Opened = WorkspaceItem & { pair: NgPair; source?: V20Connection };
type SessionTools = typeof import('./session');

export function App() {
  const [entries, setEntries] = useState<Opened[]>([]);
  const [current, select] = useState<number>();
  const [pairs, setPairs] = useState<V20Opened[]>([]);
  const workspaces: WorkspaceItem[] = [...entries, ...pairs].sort((a, b) => a.id - b.id);
  const needsAttention = workspaces.some(e => e.attention || e.gone);
  useEffect(() => { window.unleashed?.attention?.(needsAttention); }, [needsAttention]);
  const [switcher, switchController] = useState(false);
  const serial = useRef(0);
  const report = useCallback((id: number, status: WorkspaceStatus) => {
    setEntries(list => list.map(entry => entry.id === id ? { ...entry, ...status } : entry));
  }, []);
  const [modal, show] = useState<'pairUsb' | 'dual' | 'collection' | 'library' | 'v20Library' | 'help' | 'recovery' | 'firmware' | 'tester' | 'macros' | 'dtb' | 'v20' | 'games' | null>(null);
  const [pairFormat, setPairFormat] = useState<GripFormat>(BLOCK_SIZE);
  const [dualFrom, setDualFrom] = useState<Session['source']>();
  const [chosen, choose] = useState<Partial<Record<Session['source'], Partial<Record<Hand, number>>>>>({});
  function chooseStick(source: Session['source'], hand: Hand, id: number) {
    choose(prev => ({ ...prev, [source]: { ...prev[source], [hand]: id } }));
  }
  const [incoming, setIncoming] = useState<LibraryDrop>();
  const [archive, setArchive] = useState<File>();
  const [firmware, setFirmware] = useState<File[]>();
  const [recording, setRecording] = useState<File[]>();
  const reportV20 = useCallback((id: number, status: Omit<WorkspaceStatus, 'session'>) => {
    setPairs(list => list.map(entry => entry.id === id ? { ...entry, ...status } : entry));
  }, []);
  const [macro, setMacro] = useState<MacroSource>();
  const [database, setDatabase] = useState<DetentFile>();
  const [busy, setBusy] = useState('');
  const [capture, offerLegacy] = useState<LegacyCapture>();
  const [usbPrompt, prompt] = useState<{ name: string; check: () => void; cancel: () => void }>();
  const [error, setError] = useState('');
  const starting = useRef(false);
  const [updateState, setUpdateState] = useState<DesktopUpdateState>();
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const updates = window.unleashed?.updates;
  const showUpdates = updates ? () => setUpdatesOpen(true) : undefined;

  useEffect(() => {
    if (!updates) return;
    let current = true;
    const off = updates.subscribe(setUpdateState, () => {
      if (!starting.current && !document.querySelector('dialog[open]')) setUpdatesOpen(true);
    });
    updates.get().then(value => { if (current) setUpdateState(value); }).catch(() => {});
    return () => { current = false; off(); };
  }, [updates]);

  useHelpKey(current === undefined && !busy && !modal, () => show('help'));

  function resume(id?: number) {
    show(null); setIncoming(undefined); setError(''); switchController(false); select(id);
    window.scrollTo(0, 0);
  }

  // V20 releases its handle between operations. Retain ownership of the
  // original HID object until the workspace closes or the device disconnects.
  function ownerOf(choice: unknown) {
    if (!choice) return;
    return entries.find(({ session: s }) =>
      s.transport instanceof WebHidTransport && s.transport.connected && s.transport.device === choice) ??
      pairs.find(e => !e.gone && e.source?.device === choice);
  }
  function resumeOwner(choice: unknown) {
    const owner = ownerOf(choice);
    if (!owner) return false;
    resume(owner.id);
    return true;
  }

  // Invoke the HID picker directly in the click handler, while activation is valid.
  // Delay opening the handle until the workspace is ready to own it.
  async function start<T>(pick: () => Promise<T>, create: (tools: SessionTools, choice: T) =>
    Session | null | Promise<Session | null>, message: string, pairing = false) {
    if (starting.current) return;
    starting.current = true;
    setError(''); setBusy(message);
    try {
      const [choice, tools, { Workspace }] = await Promise.all([pick(), import('./session'), import('./Workspace')]);
      if (pairing && ownerOf(choice)) throw new Error('This controller is already open. Choose the opposite grip.');
      if (!pairing && resumeOwner(choice)) return;
      const session = await create(tools, choice);
      if (!session) return;
      const existing = session.unit && entries.find(entry =>
        entry.session.source === session.source && entry.session.unit === session.unit);
      if (existing) {
        await session.transport?.close();
        if (pairing) throw new Error('This unit already has a workspace. Reconnect there or choose the opposite grip.');
        resume(existing.id);
        return;
      }
      let hand: Hand | undefined;
      if (pairing) {
        try {
          const { pairedGrip } = await import('./core/gladiatorPair');
          hand = pairedGrip(session.original, session.productId)?.hand;
          if (!hand) throw new Error('The profile has no single Space Combat grip. Use Connect controller to open it separately.');
          if (entries.some(e => e.session.source === 'device' && !e.gone && e.gladiator?.hand === hand))
            throw new Error('Both profiles report a ' + hand + ' grip. Choose the opposite grip or check the module setup.');
        } catch (e) {
          await session.transport?.close();
          throw e;
        }
      }
      const id = ++serial.current;
      setEntries(list => [...list, { id, session, Workspace }]);
      if (hand) chooseStick('device', hand, id);
      else resume(id);
    } catch (e) {
      const detail = messageOf(e);
      if (!pairing) { show(null); setIncoming(undefined); }
      setError(/dynamically imported module|module script|importing a module/i.test(detail) ?
        'The editor could not load. Check the connection and reload the app. No controller was opened.' : detail);
    }
    finally { setBusy(''); starting.current = false; }
  }

  async function detectFormat(t: WebHidTransport): Promise<Capability | null> {
    setBusy('Checking USB format…');
    const { readGeneration } = await import('./usbMetadata');
    if (window.unleashed?.usbStrings) return readGeneration(t);
    // The first WebHID grant consumes the browser's user activation. Request
    // the independent WebUSB grant directly from a second click.
    return new Promise((resolve, reject) => prompt({
      name: t.name,
      check() { prompt(undefined); readGeneration(t).then(resolve, reject); },
      cancel() { prompt(undefined); resolve(null); },
    }));
  }

  function openPair(pair: NgPair, source?: V20Connection, replace?: number) {
    const id = ++serial.current;
    const session: WorkspaceItem['session'] = {
      name: 'V20 · ' + pair.name, source: source ? 'device' : pair.demo ? 'demo' : 'file',
    };
    setPairs(list => [...list.filter(entry => entry.id !== replace), { id, pair, source, session }]);
    resume(id);
  }
  function closePair(id: number, another = false) {
    setPairs(list => list.filter(entry => entry.id !== id));
    resume();
    if (another) show('v20');
  }

  const v20 = async (file?: File | 'demo') => {
    if (starting.current) return;
    starting.current = true;
    setError(''); setBusy('Opening V20 profiles…');
    try {
      if (!file) { show('v20'); window.scrollTo(0, 0); }
      else openPair(file === 'demo' ? (await import('./core/v20Demo')).ngDemo() :
        await (await import('./core/v20')).openPair(file));
    } catch (err) { setError(messageOf(err)); }
    finally { setBusy(''); starting.current = false; }
  };
  const openFiles = async (files: File[]) => {
    if (starting.current) return;
    starting.current = true; setError(''); setBusy('Identifying files…');
    try {
      const route = await (await import('./core/dropped')).routeDrop(files);
      if (route.target === 'firmware') setFirmware(files);
      else if (route.target === 'collection') setArchive(route.file);
      else setIncoming(route.input);
      show(route.target);
    } catch (err) { setError(messageOf(err)); }
    finally { setBusy(''); starting.current = false; }
  };
  const detents = async (file?: File) => {
    if (starting.current) return;
    starting.current = true;
    setError(''); setBusy('Opening detents…');
    try {
      setDatabase(file ? await (await import('./core/detentBank')).openDetentFile(file) : undefined);
      show('dtb'); window.scrollTo(0, 0);
    } catch (err) { setError(messageOf(err)); }
    finally { setBusy(''); starting.current = false; }
  };
  const macros = async (file?: File) => {
    if (starting.current) return;
    starting.current = true;
    setError(''); setBusy('Opening macros…');
    try {
      setMacro(file ? { name: file.name, data: await (await import('./macroTransfer')).readMacroFile(file) } : undefined);
      show('macros'); window.scrollTo(0, 0);
    } catch (err) { setError(messageOf(err)); }
    finally { setBusy(''); starting.current = false; }
  };
  function connectGrips(format: GripFormat) {
    resume(); setPairFormat(format); show('pairUsb');
  }
  function dual(source?: Session['source']) {
    resume(); setDualFrom(source); show('dual');
  }
  function showPair() {
    const entry = workspaces.find(e => e.id === current && e.gladiator);
    if (entry?.gladiator && pairedSources(workspaces).includes(entry.session.source)) {
      chooseStick(entry.session.source, entry.gladiator.hand, entry.id);
      dual(entry.session.source);
    } else dual();
  }
  async function openBoth(pair: OfflinePair) {
    if (starting.current) throw new Error('Wait for the previous workspace to open.');
    starting.current = true;
    try {
      const { Workspace } = await import('./Workspace');
      const add = (hand: Hand): Opened => ({
        id: ++serial.current, Workspace,
        session: { source: 'file', name: pair[hand].name, original: pair[hand].block },
      });
      const left = add('left'), right = add('right');
      setEntries(list => [...list, left, right]);
      choose(prev => ({ ...prev, file: { left: left.id, right: right.id } }));
      dual('file');
    } finally { starting.current = false; }
  }
  async function dualDemo() {
    if (starting.current) return;
    starting.current = true;
    setError(''); setBusy('Opening both Gladiators…');
    const added: Opened[] = [];
    try {
      const [{ connectDemo }, { Workspace }] = await Promise.all([import('./session'), import('./Workspace')]);
      const forget = new URLSearchParams(location.search).has('forget');
      for (const key of ['left', 'gladiator'] as const) {
        const session = await connectDemo(forget, undefined, key);
        if (entries.some(e => e.session.source === 'demo' && e.session.unit === session.unit))
          await session.transport?.close();
        else added.push({ id: ++serial.current, session, Workspace });
      }
      setEntries(list => [...list, ...added]);
      dual('demo');
    } catch (e) {
      await Promise.allSettled(added.map(e => e.session.transport?.close()));
      setError(messageOf(e));
    } finally { setBusy(''); starting.current = false; }
  }
  const demo = (model?: DemoKey) => start(async () => null,
    tools => tools.connectDemo(new URLSearchParams(location.search).has('forget'), undefined, model), 'Opening demo…');
  const file = (name: string, data: Uint8Array) => start(async () => data, (tools, bytes) => tools.openFile(name, bytes), 'Opening profile…');
  useEffect(() => {
    const model = new URLSearchParams(location.search).get('demo');
    if (model === 'v20') void v20('demo');
    else if (model === 'dual') void dualDemo();
    else if (model !== null) void demo(demoKey(model));
    else if (new URLSearchParams(location.search).has('firmware')) show('firmware');
  }, []);

  useEffect(() => {
    // Prevent an accidental drop from navigating away with a controller open.
    const prevent = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const dropped = (e: DragEvent) => {
      prevent(e);
      if (starting.current || current !== undefined || modal || document.querySelector('dialog[open]') || !e.dataTransfer?.files.length) return;
      const f = e.dataTransfer.files[0];
      const files = Array.from(e.dataTransfer.files);
      if (files.every(file => /\.(csv|vkbtest)$/i.test(file.name))) {
        setRecording(files); show('tester'); window.scrollTo(0, 0); return;
      }
      if (files.every(file => /\.(vkb|rar)$/i.test(file.name) || /^v2_20_c\.zip$/i.test(file.name))) {
        setFirmware(files); show('firmware'); return;
      }
      if (files.length > 1 || /\.zip$/i.test(f.name)) { void openFiles(files); return; }
      if (/\.dtb$/i.test(f.name)) { void detents(f); return; }
      if (isPairFile(f)) { void v20(f); return; }
      if (/\.mcr(?:\.bak)?$/i.test(f.name)) { void macros(f); return; }
      void start(() => readProfile(f), (tools, bytes) => tools.openFile(f.name, bytes), 'Opening profile…');
    };
    window.addEventListener('dragover', prevent); window.addEventListener('drop', dropped);
    return () => { window.removeEventListener('dragover', prevent); window.removeEventListener('drop', dropped); };
  }, [current, entries, pairs, modal]);

  const close = () => { show(null); setArchive(undefined); setIncoming(undefined); setFirmware(undefined); setMacro(undefined); setDatabase(undefined); setRecording(undefined); };
  const manageGames = () => { switchController(false); show('games'); };
  const grip = switcher ? entries.find(e => e.id === current && !e.gone && e.gladiator && e.session.source === 'device') : undefined;
  const attention = workspaces.some(e => e.id !== current && (e.attention || e.gone));
  return <>
    {entries.map(({ id, session, Workspace }) => <Workspace key={id} id={id} initial={session} workspaces={entries}
      visible={id === current} attention={attention} onStatus={report} pauseGames={!!(busy || modal || switcher || updatesOpen)}
      updates={showUpdates} hasUpdate={!!updateState?.available}
      switchController={() => switchController(true)}
      leave={() => { setEntries(list => list.filter(entry => entry.id !== id)); resume(); }}/>)}
    {pairs.map(({ id, pair, source, busy }) => <ToolBoundary key={id} close={() => closePair(id)}>
      <Suspense fallback={<p role="status">Opening V20 profiles…</p>}>
        <V20Editor id={id} pair={pair} source={source} visible={id === current} busy={busy}
          attention={attention} switchController={() => switchController(true)} home={() => resume()} report={reportV20}
          close={() => closePair(id)} back={() => closePair(id, true)}
          reopen={next => openPair({ name: next.device.productName + ' · slot ' + next.read.slot,
            data: next.read.original }, next, id)}/>
      </Suspense>
    </ToolBoundary>)}
    {capture && <Modal title="Unverified legacy configuration" onClose={() => offerLegacy(undefined)}>
      <p><b>{capture.name}</b> · {formatName(capture.raw.length)} · Firmware {firmwareText(capture.raw)}</p>
      <p>Both USB reads matched and passed the transfer checks. The internal checksum failed. Some older devices use a different layout. The settings could also be damaged.</p>
      <p>The controller is disconnected. Inspect a separate offline copy with a recalculated checksum, or cancel and check your USB format. You can save the untouched read in the offline workspace.</p>
      <div className="actions">
        <button className="btn" onClick={() => offerLegacy(undefined)}>Cancel</button>
        <button className="btn primary" onClick={() => {
          offerLegacy(undefined);
          void start(async () => capture, (tools, copy) => tools.inspectLegacy(copy), 'Opening offline copy…');
        }}>Inspect offline copy</button>
      </div>
    </Modal>}
    {usbPrompt && <Modal title="Check USB format" onClose={usbPrompt.cancel}>
      <p>Select <b>{usbPrompt.name}</b> again to read its USB generation and available profiles. Only one device of this model can be connected for detection.</p>
      <p className="dim">If access is unavailable, cancel and choose the size of a known .cfg under USB format. No controller settings have been read or changed.</p>
      <div className="actions">
        <button className="btn" onClick={usbPrompt.cancel}>Cancel</button>
        <button className="btn primary" onClick={usbPrompt.check}>Choose same device</button>
      </div>
    </Modal>}
    {updatesOpen && <ToolBoundary close={() => setUpdatesOpen(false)}><Suspense fallback={null}>
      <AppUpdates state={updateState} set={setUpdateState} close={() => setUpdatesOpen(false)}/>
    </Suspense></ToolBoundary>}
    {switcher && <Modal title="Switch controller" onClose={() => switchController(false)}>
      <WorkspaceList entries={workspaces} dual={showPair} manageGames={manageGames} resume={resume} current={current} busy={!!busy}/>
      <p className="dim">Open controllers stay connected. Each workspace keeps its own edits and game rules. Switching stops live links and monitoring.</p>
      <div className="actions">
        {grip && !pairedSources(entries.filter(e => !e.gone)).includes('device') &&
          <button className="btn" disabled={!!busy || grip.busy} onClick={() => {
            const size = grip.session.original.length;
            chooseStick('device', grip.gladiator!.hand, grip.id);
            connectGrips(isProfileSize(size) ? size : BLOCK_SIZE);
          }}>Connect opposite grip</button>}
        <button className="btn primary" onClick={() => resume()}>Open another</button>
      </div>
    </Modal>}
    {modal === 'games' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening game detection…</p>}>
      <GameGroup entries={entries} v20={pairs} close={close}/>
    </Suspense></ToolBoundary>}
    {modal === 'v20' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening V20 profiles…</p>}>
      <V20 open={openPair} resumeOwner={resumeOwner} close={close}/>
    </Suspense></ToolBoundary>}
    {modal === 'dtb' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening detent database…</p>}>
      <DetentDatabase source={database} close={close}/>
    </Suspense></ToolBoundary>}
    {modal === 'macros' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening macro editor…</p>}>
      <MacroHome initial={macro} close={close}/>
    </Suspense></ToolBoundary>}
    {modal === 'pairUsb' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening controller setup…</p>}>
      <ConnectGrips entries={entries} preferred={chosen.device} initial={pairFormat} busy={busy} error={error}
        choose={(hand, id) => chooseStick('device', hand, id)}
        read={format => start(pickController, (tools, device) => device ?
          tools.connectDevice(device, format === 'auto' ? detectFormat : format) : null, 'Reading stick…', true)}
        open={(left, right) => { choose(prev => ({ ...prev, device: { left, right } })); dual('device'); }}
        close={() => { setError(''); close(); }}/>
    </Suspense></ToolBoundary>}
    {modal === 'dual' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening both Gladiators…</p>}>
      <DualSticks entries={entries} initial={dualFrom} chosen={chosen} choose={chooseStick} resume={resume}/>
    </Suspense></ToolBoundary>}
    {modal === 'tester' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening controller tester…</p>}>
      <TesterHome close={close} initial={recording}/>
    </Suspense></ToolBoundary>}
    {current === undefined && modal !== 'dual' && modal !== 'tester' && modal !== 'macros' && modal !== 'dtb' && modal !== 'v20' &&
      <Home connectGrips={connectGrips} connect={(device, size) => start(() => device ? Promise.resolve(device) : pickController(),
        (tools, picked) => picked ? tools.connectDevice(picked, size === 'auto' ? detectFormat : size, offerLegacy) : null, 'Reading device…')} demo={demo} dualDemo={dualDemo} file={file} batch={openFiles} macros={macros} detents={detents} v20={v20}
        updates={showUpdates} hasUpdate={!!updateState?.available}
        tester={() => { show('tester'); window.scrollTo(0, 0); }}
        firmware={() => show('firmware')} library={() => show('library')} collection={() => show('collection')} recovery={() => show('recovery')} help={() => show('help')} busy={busy} error={modal === 'pairUsb' ? '' : error} setError={setError}>
        <WorkspaceList entries={workspaces} dual={showPair} manageGames={manageGames} resume={resume} busy={!!busy}/>
      </Home>}
    {modal === 'collection' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening library backup…</p>}>
      <Collection initial={archive} close={close}/>
    </Suspense></ToolBoundary>}
    {modal === 'library' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening library…</p>}>
      <Library initial={incoming} onClose={close} load={file} openBoth={openBoth}/>
    </Suspense></ToolBoundary>}
    {modal === 'v20Library' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening V20 library…</p>}>
      <V20Copies initial={incoming} close={close} load={value => openPair(value)}/>
    </Suspense></ToolBoundary>}
    {modal === 'firmware' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening firmware guide…</p>}>
      <FirmwareCheck close={close} initial={firmware}/>
    </Suspense></ToolBoundary>}
    {modal === 'recovery' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening recovery…</p>}>
      <Recovery close={close}/>
    </Suspense></ToolBoundary>}
    {modal === 'help' && <Help close={close}/>}
  </>;
}
