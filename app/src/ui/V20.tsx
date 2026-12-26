import { V20Routes } from './V20Routes';
import { SyncMembers } from './SyncMembers';
import { RadioMembers } from './RadioMembers';
import { HelpButton } from './Help';
import { v20Help } from '../core/helpTopics';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRightLeft, Download, FileUp, Usb } from 'lucide-react';
import type { Editor } from '../App';
import { firmwareText, firmwareWord, PROFILE_ACCEPT, profileBaseName, typeId } from '../core/block';
import { draft, push } from '../core/draft';
import type { Capability } from '../core/metadata';
import { keyboardShortcut, lineMacro, outputAt, outputFieldsAt, outputLabels, setOutputAt, type Output } from '../core/outputs';
import { useBindingDraft } from './useBindingDraft';
import { useMacroDraft } from './useMacroDraft';
import { ToolBoundary } from './ToolBoundary';
import { KeyboardCapture } from './KeyboardCapture';
import { ngAssignedCurve } from '../core/v20Curves';
import { checkPair, ngAdvanced, ngAxisFields, ngBinding, ngCombine, ngDifferences, ngLine, ngOutput,
  ngVirtualFields, openPair, type NgPair as Pair } from '../core/v20';
import { ngDemo } from '../core/v20Demo';
import { ngSlots, NgRead } from '../core/v20Usb';
import { writeNgFile } from '../core/v20File';
import { buttonRecord, ngButtonFields, ngButtonWarnings, ngFunction, ngFunctionNames, ngLabel, ngOptions, ngProtected, ngRadios,
  setNgFunction, type NgFunction, type NgTable } from '../core/v20Buttons';
import type { WorkspaceStatus } from './WorkspaceList';
import { pickController, openGranted, webHidAvailable, type WebHidTransport } from '../core/webhid';
import { download, slug, usbLock } from '../session';
import { readGeneration } from '../usbMetadata';
import { SaveV20, V20Library } from './V20Library';
import { V20Write, type V20Connection } from './V20Write';
import { V20AxisWatch } from './V20AxisWatch';
import { useWatchedLines, V20Activity, V20Logic, type V20Watch } from './V20Watch';
import type { Lamp } from '../core/lighting';
import { ngClipboards, V20Clipboard, type NgClipboards } from './V20Clipboard';
import { V20Lighting } from './V20Lighting';
import { V20Generator } from './V20Generator';
import { V20Curves } from './V20Curves';
import type { CheckTarget } from '../core/profileCheck';
import { V20Device } from './V20Device';
import { V20Encoder } from './V20Encoder';
import { V20Rebuild } from './V20Rebuild';
import { V20Routing } from './V20Routing';
import { V20Units } from './V20Units';
import { HistoryButtons, useEditorKeys, type Step } from './EditorTools';
import { Sections, Settings } from './Settings';
import { CompareV20, Differences, RestoreV20, type Comparison } from './V20Compare';
import { hexId, Issues, messageOf, Modal, Notice, NumberField, range, Toggle } from './shared';

const V20Bindings = lazy(() => import('./V20Bindings').then(m => ({ default: m.V20Bindings })));
const V20Report = lazy(() => import('./V20Report').then(m => ({ default: m.V20Report })));
const Macros = lazy(() => import('./Macros').then(m => ({ default: m.Macros })));
type Editable = Pick<Editor, 'block' | 'original' | 'edit' | 'workspace'>;

function PairFile({ label, load, error, disabled }: {
  label: string; load: (pair: Pair) => void; error: (message: string) => void; disabled?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [waiting, wait] = useState(false);
  return <>
    <button className="btn" disabled={disabled || waiting} onClick={() => ref.current?.click()}><FileUp/>{label}</button>
    <input type="file" accept={PROFILE_ACCEPT} aria-label={label} hidden ref={ref} onChange={async event => {
      const file = event.currentTarget.files?.[0]; event.currentTarget.value = '';
      if (!file) return;
      wait(true);
      try { load(await openPair(file)); }
      catch (e) { error(messageOf(e)); }
      finally { wait(false); }
    }}/>
  </>;
}

function V20Compatibility() {
  return <p className="dim"><b>V20 file compatibility</b> · V20 .cfg exchange failed in both directions with VKBDevCfg 0.93.89 and 0.94.52 in simulated tests.
    Keep the original .bin from the controller. Converting to .cfg replaces the first four bytes.</p>;
}

export function V20({ open, resumeOwner, close }: {
  open: (pair: Pair, source?: V20Connection) => void; resumeOwner: (device: HIDDevice) => boolean; close: () => void;
}) {
  const [hid, connect] = useState<WebHidTransport>();
  const [info, describe] = useState<Capability>();
  const [slot, select] = useState(0);
  const [withUnits, includeUnits] = useState(false);
  const [error, warn] = useState('');
  const [progress, status] = useState('');
  const mounted = useRef(true);
  const busy = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!hid) return;
    const lost = (e: HIDConnectionEvent) => {
      if (hid.device !== e.device) return;
      connect(undefined); describe(undefined); warn('USB disconnected. Choose the controller again.');
    };
    navigator.hid.addEventListener('disconnect', lost);
    return () => { navigator.hid.removeEventListener('disconnect', lost); void hid.close(); };
  }, [hid]);
  useEffect(() => {
    if (!progress) return;
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [progress]);

  async function run() {
    if (busy.current) return;
    busy.current = true;
    warn('');
    try {
      if (!hid) {
        includeUnits(false);
        status('Choose a controller…');
        const picked = await pickController();
        if (!picked || !mounted.current || resumeOwner(picked)) return;
        const device = await openGranted(picked);
        if (!mounted.current) await device.close();
        else connect(device);
      } else if (!info) {
        status('Checking USB generation…');
        const generation = await readGeneration(hid);
        const slots = ngSlots(generation);
        if (!slots.length) throw new Error('The controller did not report an occupied profile.');
        describe(generation); select(slots[0]);
      } else {
        status('Starting read…');
        const read = await usbLock(() => NgRead.read(hid, info, slot, status, withUnits));
        await hid.close();
        connect(undefined); describe(undefined);
        includeUnits(false);
        if (mounted.current) open({ name: hid.name + ' · slot ' + slot, data: read.original },
          { device: hid.device, version: info.version, read });
      }
    } catch (e) {
      if (hid && !hid.connected) { connect(undefined); describe(undefined); }
      warn(messageOf(e));
    } finally { status(''); busy.current = false; }
  }


  return <>
    <header className="workspace-bar">
      <button className="icon-btn" disabled={!!progress} aria-label="Back to home" onClick={close}><ArrowLeft/></button>
      <h1>V20 profiles</h1>
      <HelpButton start="V20#read-and-back-up-a-controller" disabled={!!progress}/>
    </header>
    <main className="work-page v20-page">
      <Notice kind="warn">For experimental NJoy32 Next Generation controllers only. This tool reads two 3,072-byte records. Hardware writes are experimental and require a live read, automatic backup and explicit confirmation. Files open offline.</Notice>
      <div className="cols">
        <section className="panel">
          <h2>{hid?.name || 'Read from USB'}</h2>
          {info ? <><p>{[info.platform, info.revision, info.generation].filter(Boolean).join(' · ')}</p>
            <label className="field">Profile slot<select value={slot} disabled={!!progress} onChange={e => select(+e.target.value)}>
              {ngSlots(info).map(n => <option key={n} value={n}>{n} · {info.profiles[n] || 'Stored profile'}</option>)}
            </select></label>
            <Toggle label="Also read unit inventory" checked={withUnits} disabled={!!progress} set={includeUnits}/>
            <p className="dim">This temporarily selects a transfer slot, reads both records and returns the selector to slot 0. Keep the controller connected throughout.</p></>
            : <p>Use the same controller for the HID and USB prompts. The app checks USB string 12 before sending a configuration request.</p>}
          {!webHidAvailable() && <Notice>Use desktop Chrome, Edge or the desktop app for USB access.</Notice>}
          <div className="row">
            {hid && <button className="btn" disabled={!!progress} onClick={() => { connect(undefined); describe(undefined); warn(''); }}>Disconnect</button>}
            <button className="btn primary" disabled={!webHidAvailable() || !!progress} onClick={run}><Usb/>
              {!hid ? 'Choose controller' : !info ? 'Check generation' : 'Read V20 records'}</button>
          </div>
        </section>
        <section className="panel">
          <h2>Open a V20 file</h2>
          <V20Compatibility/>
          <p>Choose a 6,208-byte .cfg or .bak file, or a raw 6,144-byte .bin with one controller record and one profile. Use a file from the same NG firmware revision.</p>
          <div className="row"><PairFile label="Open V20 file" load={open} error={warn} disabled={!!hid || !!progress}/>
            <V20Library load={p => open(p)} disabled={!!hid || !!progress}/>
            <button className="btn" disabled={!!hid || !!progress} onClick={() => open(ngDemo())}>Try the V20 demo</button></div>
        </section>
      </div>
      {error && <Notice kind="warn">{error}</Notice>}
    </main>
    {progress && <Modal title="Read V20 profiles" locked onClose={() => {}}><p role="status">{progress}</p></Modal>}
  </>;
}

export function V20Editor({ id, pair, source, close, back, reopen, report, visible, busy, attention, switchController, home }: {
  id: number; report: (id: number, status: Omit<WorkspaceStatus, 'session'>) => void;
  visible: boolean; busy?: boolean; attention: boolean; switchController: () => void; home: () => void;
  pair: Pair; source?: V20Connection; close: () => void; back: () => void; reopen: (next: V20Connection) => void;
}) {
  const [history, update] = useState(() => draft(checkPair(pair.data)));
  const [clips] = useState(() => ngClipboards(pair.name, !!source));
  const [saved, mark] = useState(pair.data);
  const [section, show] = useState(0);
  const [listener, observe] = useState<{ hid: WebHidTransport; axes: boolean }>();
  const axisPage = section <= 2;
  const watch = listener?.axes === false ? listener.hid : undefined;
  const setWatch = (hid?: WebHidTransport) => observe(hid && { hid, axes: axisPage });
  const bank = useMacroDraft();
  const bindings = useBindingDraft();
  const sheetPage = section === 11;
  const saveSheet = () => { ask(undefined); show(11); bindings.show('save'); };
  const [message, notify] = useState('');
  const macros = section === 9;
  const saveBank = () => { ask(undefined); show(9); bank.show('save'); };
  const [route, chooseRoute] = useState(0);
  const [focus, focusSetting] = useState<CheckTarget>();
  const [target, startButtons] = useState<{ index: number; tab: number }>();
  const [record, selectRecord] = useState(0);
  const [light, selectLight] = useState(0);
  const [lamp, testLamp] = useState<Lamp>();
  const [axis, selectAxis] = useState(1);
  const [sensor, selectSensor] = useState(1);
  const [curve, selectCurve] = useState(0);
  const [compare, choose] = useState<Comparison>();
  const [error, warn] = useState('');
  const [discard, ask] = useState<'back' | 'home'>();
  const { block } = history.present;
  const combine = ngCombine(sensor - 1).read(block);
  const original = pair.data;
  const dirty = useMemo(() => saved.some((v, i) => block[i] !== v), [saved, block]);
  const changes = useMemo(() => ngDifferences(block, original), [block, original]);
  const group = useRef({ key: '', time: 0 });
  const step: Step = apply => {
    group.current.key = ''; update(apply);
  };
  const ed: Editable = {
    workspace: pair.name + ' · #' + id, block, original,
    edit(mutate, _confidence, key, onCommit) {
      try {
        const next = block.slice();
        mutate(next); checkPair(next);
        const time = performance.now();
        const merge = !!key && key === group.current.key && time - group.current.time < 600;
        update(h => push(h, { block: next }, merge));
        group.current = { key: key ?? '', time }; warn(''); onCommit?.();
      } catch (e) { warn(messageOf(e)); }
    },
  };
  const format = pair.header ? '.cfg' : '.bin';
  const other = pair.header ? '.bin' : '.cfg';
  const saveFile = (extension: '.bin' | '.cfg') => {
    try {
      const bytes = extension === '.cfg' ? writeNgFile(block, pair.header) : block;
      const base = slug(profileBaseName(pair.name, true));
      download(base + '-v20' + extension, bytes);
      // A conversion drops the header or replaces bytes from the raw read.
      // Only the original format can represent everything in this draft.
      if (extension === format) mark(block);
      ask(undefined); warn('');
    } catch (e) { ask(undefined); warn(messageOf(e)); }
  };
  const save = () => saveFile(format);
  const unsaved = dirty || bank.dirty || bindings.dirty;
  useEffect(() => report(id, { dirty: unsaved }), [id, report, unsaved]);
  const currentStep = sheetPage ? bindings.step : macros ? bank.step : step;
  const editAxis = (index: number) => { selectAxis(index + 1); selectSensor(ngBinding(index).read(block)); show(0); };
  const editButton = (index: number, tab: number) => { startButtons({ index, tab }); show(3); };
  const inspect = (target: CheckTarget) => {
    const { section, index } = target;
    focusSetting(target);
    switch (section) {
      case 'axis': return editAxis(index);
      case 'input': selectSensor(index + 1); return show(0);
      case 'contact': return editButton(index, 1);
      case 'layer': return editButton(index, 2);
      case 'output': return editButton(index, 0);
      case 'unit': return show(4);
      case 'device': return show(5);
      case 'light': selectLight(index); return show(6);
      case 'logic': selectRecord(index); return show(7);
    }
  };
  useEditorKeys({ guard: unsaved, save: sheetPage ? saveSheet : macros ? saveBank : save, step: currentStep,
    busy: !visible || !!discard || !!bank.dialog || !!bindings.dialog });
  const exit = (where: 'back' | 'home') => unsaved ? ask(where) : where === 'back' ? back() : close();
  return <>
    {visible && <header className="workspace-bar">
      <button className="icon-btn" aria-label="Back to home" onClick={() => exit('home')}><ArrowLeft/></button>
      <h1>V20 profiles</h1>
      <HelpButton start={v20Help[section]}/>
      <HistoryButtons history={sheetPage ? bindings.history : macros ? bank.history : history} step={currentStep}/>
      {sheetPage ? <>
        <button className="btn primary" onClick={saveSheet}>Save sheet</button>
        <button className="btn optional" onClick={() => bindings.show('library')}>Sheets</button>
      </> : macros ? <button className="btn primary" onClick={saveBank}>Save bank</button> :
        <button className="btn primary" onClick={save}><Download/>Export<span className="optional"> {format}</span></button>}
    </header>}
    <main hidden={!visible} className="work-page v20-page">
      {visible && <div className="spread"><div><h2>{pair.name}</h2>
        <small>6,144 bytes · Type 0x{hexId(typeId(block), 2)}{firmwareWord(block) > 0 && firmwareWord(block) !== 0xffff && ' · Firmware ' + firmwareText(block)} · {changes.length} changed{dirty ? ' · Unsaved profile' : ''}{bank.dirty ? ' · Unsaved macros' : ''}{bindings.dirty ? ' · Unsaved sheet' : ''}</small></div>
        <div className="row">
          <button className="btn" aria-haspopup="dialog" aria-label="Switch controller" onClick={switchController} disabled={busy}>
            <ArrowRightLeft/>Switch controller{attention && <span className="pill warn">Check</span>}
          </button>
          <SaveV20 source={source?.read} pair={{ ...pair, data: block }} saved={() => { mark(block); warn(''); }}/>
          <button className="btn" onClick={() => saveFile(other)}><Download/>Save as {other}</button>
          <button className="btn" onClick={() => exit('back')}>Open another pair</button>
        </div>
      </div>}
      {visible && <V20Compatibility/>}
      {visible && source?.read.inventory && section !== 4 && <p className="dim">Unit inventory · {source.read.inventory.length} reported.
        {' '}<button className="link" onClick={() => show(4)}>Compare units</button></p>}
      {pair.demo ? <Notice>
        Offline example with invented values. Keep it off real hardware. Try the two-button chord in{' '}
        <button className="link" onClick={() => { selectRecord(0); show(7); }}>Boolean record 1</button>, then follow its LED rule.
        {' '}Axis 3 also drives four <button className="link" onClick={() => { chooseRoute(8); show(2); }}>button zones</button>.
      </Notice> : source ? <V20Write source={source} id={id} report={report} visible={visible} home={home} lamp={lamp} closeLamp={() => testLamp(undefined)} watch={listener?.hid} setWatch={setWatch}
        watchHere={!visible || listener && listener.axes !== axisPage ? undefined :
          axisPage ? 'axes' : section === 3 || section === 6 || section === 7 || sheetPage ? 'buttons' : undefined}
        bank={bank} macros={macros} dirty={unsaved} reopen={reopen} draft={block} original={original} changed={!!changes.length}
        saved={() => mark(block)}><Differences data={block} baseline={original} warnings={false}/></V20Write> :
        <Notice>Offline V20 draft. {pair.header ? 'Both .cfg checksums passed when opened.' : 'Raw records have no verified file checksum.'} Export keeps the {format} format. Save as creates a converted copy and leaves edits marked unsaved. Match the NG firmware revision.</Notice>}
      {visible && <>
      {error && <Notice kind="warn">{error}</Notice>}
      <Sections names={['Axes', 'Curves', 'Routing', 'Buttons', 'Units', 'Device', 'Lighting', 'Boolean', 'Compare', 'Macros', 'Report', 'Bindings']} label="V20 tools" selected={section}
        select={n => { startButtons(undefined); focusSetting(undefined); selectLight(0); show(n); }}/>
      {section === 10 && <ToolBoundary><Suspense fallback={<p>Preparing report…</p>}>
        <V20Report inspect={inspect} name={pair.name} block={block} original={original} source={source ? 'device' : pair.demo ? 'demo' : 'file'}
          editButton={editButton} editAxis={editAxis} bindings={() => show(11)}
          editRule={index => { selectRecord(index); show(7); }}/>
      </Suspense></ToolBoundary>}
      {sheetPage && <ToolBoundary><Suspense fallback={<p>Preparing binding sheet…</p>}>
        <V20Bindings watch={watch} slot={source?.read.slot} draft={bindings} name={pair.name} block={block} original={original} editAxis={editAxis} editButton={editButton}/>
      </Suspense></ToolBoundary>}
      {axisPage && listener?.axes && source && <V20AxisWatch watch={listener.hid} slot={source.read.slot}
        original={original} selected={section === 0 ? axis - 1 : undefined} select={editAxis}/>}
      {section === 0 && <div className="cols">
        <section className="panel">
          <h2>Logical output</h2>
          <NumberField label="Logical axis" min={1} max={32} value={axis} set={selectAxis}/>
          <Settings ed={ed} fields={ngAxisFields(axis - 1)}/>
          <div className="row"><button className="btn" onClick={() => selectSensor(ngBinding(axis - 1).read(block))}>Show bound axis</button></div>
        </section>
        <section className="panel">
          <h2>Input processing</h2>
          <NumberField label="Virtual axis" min={1} max={32} value={sensor} set={selectSensor}/>
          <Settings ed={ed} fields={ngVirtualFields(block, sensor - 1)}/>
          <div className="row"><button className="btn" onClick={() => { selectCurve(ngAssignedCurve(block, sensor - 1)); show(1); }}>
            Edit curve {ngAssignedCurve(block, sensor - 1) + 1}</button>
            {combine > 0 && combine <= 8 && <button className="btn" onClick={() => { chooseRoute(combine - 1); show(2); }}>
              Edit combine {combine}</button>}</div>
        </section>
      </div>}
      {section === 1 && <V20Curves ed={ed} index={curve} choose={selectCurve} axis={n => { selectSensor(n); show(0); }}
        line={(table, n) => { startButtons({ index: n - 1, tab: table === 'contact' ? 1 : 2 }); show(3); }}/>}
      {section === 2 && <V20Routing ed={ed} selected={route} choose={chooseRoute}
        axis={n => { selectSensor(n); show(0); }} sensor={sensor}
        open={n => { startButtons({ index: n, tab: ngAdvanced.read(block) ? 2 : 0 }); show(3); }}/>}
      {section === 3 && <Lines ed={ed} clips={clips} target={target} watch={watch} slot={source?.read.slot} macro={n => { bank.select(n); show(9); }}/>}
      {macros && <ToolBoundary><Suspense fallback={<p>Opening macros…</p>}>
        <h2>{bank.name || (bank.device ? 'Controller macro bank' : 'Macro bank')}</h2>
        {message && <Notice kind="ok">{message} <button className="link" onClick={() => notify('')}>Dismiss</button></Notice>}
        <Macros bank={bank} session={{ name: source?.device.productName || pair.name }} actions={{ notify }} connected={!!source}
          assignments={{ block, edit: ed.edit, open: index => { startButtons({ index, tab: 0 }); show(3); } }}/>
      </Suspense></ToolBoundary>}
      {section === 4 && <V20Units ed={ed} initial={focus?.section === 'unit' ? focus.index : undefined} inventory={source?.read.inventory}/>}
      {section === 5 && <V20Device ed={ed} initial={focus?.section === 'device' ? focus : undefined} buttons={(index, mode) => {
        if (index !== undefined) editButton(index, mode === 1 ? 2 : 0);
        else { startButtons(undefined); show(3); }
      }}
        contact={index => { startButtons({ index, tab: 1 }); show(3); }}/>}
      {section === 6 && <V20Lighting ed={ed} clips={clips} initial={light} watch={watch} slot={source?.read.slot} editButton={editButton}
        test={source && !watch && !source.read.lightRefusal ? testLamp : undefined}
        openLogic={n => { selectRecord(n); show(7); }}/>}
      {section === 7 && <V20Logic ed={{ ...ed, openLight: id => { selectLight(id); show(6); } }} watch={watch} slot={source?.read.slot}
        index={record} select={selectRecord}
        clipboard={<V20Clipboard area="logic" scope={clips} ed={ed} index={record} select={selectRecord}/>}
        line={(index, layer) => { startButtons({ index, tab: [1, 2, 0][layer] }); show(3); }}/>}
      {section === 8 && <section className="panel">
        <div className="spread"><h2>Compare with {compare?.name ?? 'the original'}</h2>
          <div className="row"><PairFile label="Compare file" load={p => { choose(p); warn(''); }} error={warn}/>
            <V20Library compare load={(p, entry) => { choose({ ...p, entry }); warn(''); }}/>
            {!source && <V20Rebuild current={block} apply={next => { ed.edit(b => b.set(next)); choose(undefined); }}/>}
            {compare && <button className="btn" onClick={() => choose(undefined)}>Use original</button>}</div>
        </div>
        {compare && (pair.header || compare.header) && <p className="dim">Controller offsets 0–3 contain the file checksum for .cfg files. Changes there can reflect file format or edits anywhere in the pair.</p>}
        {compare && <RestoreV20 source={source?.read} comparison={compare} draft={block}
          apply={next => { ed.edit(b => b.set(next)); choose(undefined); }}/>}
        <CompareV20 data={block} baseline={compare?.data ?? original} comparison={!!compare}/>
      </section>}
      </>}
    </main>
    {discard && <Modal title="Unsaved V20 changes" onClose={() => ask(undefined)}>
      <p>{dirty && 'Export your draft to keep these edits. '}{bank.dirty && 'Save the macro bank separately to keep your sequences. '}
        {bindings.dirty && 'Save the binding sheet to keep your game actions.'}</p>
      <div className="actions"><button className="btn" onClick={() => ask(undefined)}>Keep editing</button>
        <button className="btn risky" onClick={discard === 'home' ? close : back}>Discard and close</button>
        {dirty && <button className="btn primary" onClick={save}>Export {format}</button>}
        {bank.dirty && <button className="btn primary" onClick={saveBank}>Save macros</button>}
        {bindings.dirty && <button className="btn primary" onClick={saveSheet}>Save sheet</button>}</div>
    </Modal>}
  </>;
}

function Lines({ ed, clips, target, macro, watch, slot }: V20Watch & { ed: Editable; clips: NgClipboards; macro: (index: number) => void; target?: { index: number; tab: number } }) {
  const [line, select] = useState(target?.index ?? 0);
  const [tab, switchTab] = useState(target?.tab ?? 0);
  const live = useWatchedLines(watch);
  const [follow, sync] = useState(false);
  const held = tab === 1 ? live?.lines : tab === 2 ? live?.after : live?.logical;
  const last = useRef<NonNullable<typeof live>['monitor']['lastPress']>();
  const [search, filter] = useState('');
  const [changed, edited] = useState(false);
  const table: NgTable | undefined = tab === 1 ? 'contact' : tab === 2 ? 'layer' : undefined;
  const advanced = ngAdvanced.read(ed.block);
  const go = (next: number) => { switchTab(next); filter(''); edited(false); };
  const jump = (n: number, next: number) => { go(next); select(n); };
  useEffect(() => {
    if (!watch) sync(false);
    const event = live?.monitor.lastPress;
    if (!event || event === last.current) return;
    last.current = event;
    if (!follow || tab !== 1 || slot !== live?.activeSlot || document.querySelector('dialog[open]') ||
        document.activeElement?.matches('select, textarea, input:not([type=checkbox]), [contenteditable]')) return;
    filter(''); edited(false); select(event.control - 1);
  }, [watch, live, slot, tab, follow]);
  const rows = useMemo(() => range(128).map(i => {
    const row = ngLine(ed.block, i);
    const at = table ? buttonRecord(table, i) : ngOutput(i);
    const bytes = table === 'contact' ? row.contact : table ? row.layer : row.output;
    return { i, bytes, name: table ? ngLabel(ngFunction(ed.block, table, i)) : row.name,
      note: table ? 'Output · ' + row.name : 'Contact ' + row.contact + (advanced ? ' · Layer ' + row.layer : ''),
      changed: ed.block.subarray(at, at + (table ? 3 : 2)).some((v, n) => v !== ed.original[at + n]) };
  }), [ed.block, ed.original, table, advanced]);
  const visible = rows.filter(row => (!changed || row.changed) &&
    (row.i + 1 + ' ' + row.name + ' ' + row.note + ' ' + row.bytes).toLowerCase().includes(search.toLowerCase().trim()));
  const selected = useRef<HTMLButtonElement>(null);
  const rowIndex = visible.findIndex(row => row.i === line);
  useEffect(() => {
    // Keep a typed or linked line visible inside its own list. Scrolling
    // the page to this item would pull the editor off screen on phones.
    const row = selected.current, list = row?.parentElement;
    if (!list || !row) return;
    const box = list.getBoundingClientRect(), item = row.getBoundingClientRect();
    if (item.top < box.top) list.scrollTop -= box.top - item.top;
    else if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom;
  }, [line, tab, rowIndex]);
  const at = ngOutput(line), kind = outputAt(ed.block, at), binding = lineMacro(ed.block, line);
  const label = table === 'contact' ? 'Physical contact' : table ? 'Virtual line' : 'Logical line';
  return <>
    {watch && <V20Activity live={live} slot={slot} open={jump}/>}
    <div className="spread ng-mode">
      <Sections label="Button table" names={['Logical', 'Physical', 'Virtual']} selected={tab} select={go}/>
      {watch && tab === 1 && <Toggle label="Select what I press" checked={follow} set={sync} disabled={!live || slot !== live.activeSlot}/>}
      <Settings ed={ed} fields={[ngAdvanced]}/>
    </div>
    {table === 'layer' && !advanced && <Notice>Advanced mapping is off. Editing a virtual line does not turn it on.</Notice>}
    <div className="cols">
      <section className="panel">
        <div className="spread"><h2>Button records</h2>
          <Toggle label="Edited only" checked={changed} set={edited}/>
        </div>
        <input type="search" aria-label="Filter button records" className="search" value={search} onChange={e => filter(e.target.value)}
          placeholder="Find a line, assignment or byte sequence"/>
        <div className="ng-lines" role="group" aria-label={label + 's'}>
          {visible.map(row => <button key={row.i} ref={line === row.i ? selected : null} className={held?.has(row.i + 1) ? 'held' : undefined} aria-pressed={line === row.i} onClick={() => select(row.i)}>
            <b>{row.i + 1}</b><span>{row.name}{held?.has(row.i + 1) && <em className="pill ok">Live</em>}{row.changed && ' · Edited'}<small>{row.note}</small></span>
            <code>{row.bytes}</code></button>)}
          {!visible.length && <p>No matching lines.</p>}
        </div>
      </section>
      <section className="panel">
        <div className="spread"><h2>{label} {line + 1}</h2><code>{rows[line].bytes}</code></div>
        <NumberField label="Line" value={line + 1} min={1} max={128} set={n => select(n - 1)}/>
        {table ? <NgFunctionEditor ed={ed} table={table} line={line} open={n => jump(n, tab)} select={n => jump(n, advanced ? 2 : 0)}/> : <>
          <label className="field">Output<select aria-label="Output" value={kind} onChange={e => {
            const value = e.target.value as Output;
            ed.edit(b => setOutputAt(b, at, value));
          }}>
            {kind === 'unknown' && <option value="unknown">Stored value</option>}
            {Object.entries(outputLabels).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select></label>
          {kind === 'key' && <KeyboardCapture apply={(usage, mods) => ed.edit(b => keyboardShortcut(b, line, usage, mods))}/>}
          <Settings ed={ed} fields={outputFieldsAt(ed.block, at, ed.block)}/>
          {binding !== undefined && binding >= 0 && binding < 118 &&
            <button className="btn" onClick={() => macro(binding)}>Open macro {binding + 1}</button>}
        </>}
        <V20Routes block={ed.block} index={line} physical={tab === 1} jump={jump}
          live={slot !== undefined && live?.activeSlot === slot ? live : null}/>
        <div className="row">
          <V20Clipboard key={tab} area={table ?? 'output'} scope={clips} ed={ed} index={line} select={n => jump(n, tab)}/>
          {['Logical', 'Physical', 'Virtual'].map((name, i) => i === tab ? null :
            <button key={name} className="btn" onClick={() => go(i)}>{name} {line + 1}</button>)}
        </div>
      </section>
    </div>
  </>;
}

function NgFunctionEditor({ ed, table, line, select, open }: {
  ed: Editable; table: NgTable; line: number; select: (n: number) => void; open: (n: number) => void;
}) {
  const kind = ngFunction(ed.block, table, line);
  const choices = ngOptions(table);
  const protectedRecord = ngProtected(kind);
  const shared = table === 'contact' && (kind === 'encoder' || kind === 'continuation' || kind === 'genF');
  const fields = ngButtonFields(ed.block, table, line);
  const unsupported = !choices.includes(kind as NgFunction);
  return <>
    <label className="field">{table === 'contact' ? 'Contact function' : 'Virtual function'}
      <select value={kind} disabled={protectedRecord} onChange={e => {
        const value = e.target.value as NgFunction;
        ed.edit(b => setNgFunction(b, table, line, value));
      }}>
        {unsupported && <option value={kind}>{ngLabel(kind)}{!shared && ' · preserved'}</option>}
        {choices.map(k => <option key={k} value={k}>{ngFunctionNames[k]}</option>)}
      </select>
    </label>
    {shared ? null : kind === 'storage' ? <Notice>These bytes hold settings for the axis generator on physical contact {line + 1}.</Notice> :
      protectedRecord ? <Notice>This assignment uses more than one record. Its bytes are preserved.</Notice> :
      unsupported ? <Notice kind="warn">The editor preserves this record. Choosing a new function replaces its three bytes.</Notice> :
      <Settings ed={ed} fields={fields}/>}
    {kind === 'alt' && table === 'contact' && <p className="dim">Use Pulse and Start on together to include this latch in Synchronize.</p>}
    {kind === 'sync' && table === 'contact' && <SyncMembers ed={ed} index={line} select={open}/>}
    {kind === 'radio' && table === 'contact' && <RadioMembers ed={ed} table={ngRadios} index={line} select={open}/>}
    {kind === 'curves' && <p className="dim">Axis 0 is off. Crv1 follows each virtual axis’s assigned curve. Crv2 uses the curve numbers stored here.</p>}
    <Issues list={ngButtonWarnings(ed.block, table, line)}/>
    {kind === 'dz' && <p className="dim">Both modes share the same three axis targets. Use 0 to leave a target off.</p>}
    {table === 'contact' && <V20Encoder key={line} ed={ed} line={line} open={open} output={select}/>}
    {table === 'contact' && <V20Generator key={'gen/' + line} ed={ed} line={line}/>}
    {table === 'layer' && kind !== 'storage' && <p className="dim">Check the corresponding physical function before use. Some functions share resources across layers.</p>}
  </>;
}
