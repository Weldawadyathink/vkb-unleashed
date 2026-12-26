import { lazy, memo, Suspense, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { zipSync } from 'fflate';
import { ArrowLeft, ChevronRight, Columns2, Download, HardDriveDownload, NotebookText, RotateCcw } from 'lucide-react';
import { blockCrcOk, cfgEncrypt } from '../core/block';
import { activeRestriction } from '../core/activeSlot';
import { bindingRows, layerAction, LAYERS, type BindingRow } from '../core/bindings';
import { gladiatorChart, lineOf, type GroupDef } from '../core/chart';
import { gripLabel, premium } from '../core/gladiator';
import { pairedGrip } from '../core/gladiatorPair';
import { MockStick } from '../core/mock';
import type { ReportMonitor } from '../core/input';
import { contactStates, handReading, travelOutputs, type HandReading } from '../core/gladiatorCheck';
import { CheckReport, TravelCheck, type PairReading } from './GladiatorCheck';
import { deviceReport } from '../core/report';
import { wiring, type Control } from '../core/wiring';
import { download, type Source } from '../session';
import { CompactStick } from './CompactStick';
import { GladiatorSetup } from './GladiatorSetup';
import { DemoPad } from './DemoPad';
import { Brand } from './Home';
import { messageOf, Notice } from './shared';
import { useLive } from './useLive';
import { pairedSources, type OpenWorkspace } from './WorkspaceList';
import './dual-sticks.css';

const GladiatorCentre = lazy(() => import('./GladiatorCentre'));
const CompareContacts = lazy(() => import('./CompareContacts'));
const PairedBackup = lazy(() => import('./PairedBackup'));
const DualSheet = lazy(() => import('./DualSheet'));

const sources = { demo: 'Simulated input', file: 'Offline files', device: 'USB controllers' };
const hands = { left: 'Left', right: 'Right' };
type Hand = keyof typeof hands;
type Resume = (id?: number) => void;
type Read = () => HandReading;

export default function DualSticks({ entries, initial, resume, chosen, choose }: {
  chosen: Partial<Record<Source, Partial<Record<Hand, number>>>>;
  choose: (source: Source, hand: Hand, id: number) => void;
  entries: OpenWorkspace[]; initial?: Source; resume: Resume;
}) {
  const [centre, showCentre] = useState(false);
  const [backup, setBackup] = useState(false);
  const [report, showReport] = useState<PairReading>();
  const left = useRef<Read>(null), right = useRef<Read>(null);
  const [comparing, compare] = useState(false);
  const [preview, display] = useState<OpenWorkspace[]>();
  const [preferred, setPreferred] = useState(initial);
  const [reset, setReset] = useState(0);
  const available = pairedSources(entries);
  const source = preferred && available.includes(preferred) ? preferred : available[0];
  const [error, warn] = useState('');
  const sticks = (['left', 'right'] as const).map(hand => {
    const options = entries.filter(e => e.session.source === source && e.gladiator?.hand === hand);
    const entry = options.find(e => e.id === chosen[source]?.[hand]) ?? options[0];
    return { hand, options, entry };
  });
  const canExport = source && sticks.every(({ entry }) => entry && !entry.busy && !entry.session.unverifiedRead);
  const edited = source && sticks.some(s => s.entry?.profileChanged);
  function checks() {
    warn('');
    if (source !== 'device' && source !== 'demo') return;
    try {
      if (!left.current || !right.current) throw new Error('Wait for input from both sticks.');
      showReport({ source, left: left.current(), right: right.current() });
    } catch (e) { warn(messageOf(e)); }
  }
  function save(drafts = false) {
    warn('');
    try {
      const files: Record<string, Uint8Array> = {};
      const prefix = (source === 'demo' ? 'demo-' : '') + (drafts ? 'draft-' : '');
      for (const { entry, hand } of sticks) {
        const { original, unverifiedRead, productId } = entry.session;
        const block = drafts ? entry.gladiator!.diagram().block : original;
        if (unverifiedRead || !blockCrcOk(block)) throw new Error('Check the ' + hand + ' profile in its workspace before exporting.');
        if (drafts && pairedGrip(block, productId)?.hand !== hand)
          throw new Error('Check the grip in the ' + hand + ' draft. Save it separately if you changed the modules.');
        files[prefix + 'gladiator-' + hand + '.cfg'] = cfgEncrypt(block);
      }
      const date = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      download(prefix + 'dual-gladiators-' + date + '.zip', zipSync(files, { level: 0 }), 'application/zip');
    } catch (e) { warn(messageOf(e)); }
  }
  if (comparing && source) return <Suspense fallback={<p role="status">Preparing contacts…</p>}>
    <CompareContacts key={sticks.map(s => s.entry.id).join('-')} entries={{ left: sticks[0].entry, right: sticks[1].entry }}
      close={() => { compare(false); window.scrollTo(0, 0); }}
      open={(entry, line, area = 'buttons') => { entry.gladiator!.jump(area, line - 1); resume(entry.id); }}/>
  </Suspense>;
  if (preview) return <Suspense fallback={<p role="status">Preparing both binding sheets…</p>}>
    <DualSheet entries={preview} close={() => { display(undefined); window.scrollTo(0, 0); }}
      open={entry => { entry.gladiator!.jump('bindings'); resume(entry.id); }}/>
  </Suspense>;
  return <main className="dual-sticks">
    <div className="spread">
      <Brand/>
      <button className="btn" onClick={() => resume()}><ArrowLeft/>Workspaces</button>
    </div>
    <header className="spread">
      <div>
        <h1>Dual Gladiators</h1>
        <p className="dim">Space Combat Edition · {source ? sources[source] : 'Open a left and a right grip'}</p>
      </div>
      <div className="row">
        {available.length > 1 && <select aria-label="Controller source" value={source} onChange={e => setPreferred(e.target.value as Source)}>
          {available.map(s => <option key={s} value={s}>{sources[s]}</option>)}
        </select>}
        {source && <button className="btn" disabled={sticks.some(s => s.entry.busy)}
          onClick={() => { compare(true); window.scrollTo(0, 0); }}><Columns2/>Compare controls</button>}
        {source && <button className="btn" disabled={sticks.some(s => s.entry.busy)}
          onClick={() => { display(sticks.map(s => s.entry)); window.scrollTo(0, 0); }}>
          <NotebookText/>Both binding sheets</button>}
        {source && <button className="btn" onClick={() => save()} disabled={!canExport}
          title="Two original .cfg files, without draft edits, other slots or macros"><Download/>Save originals (ZIP)</button>}
        {edited && <button className="btn" onClick={() => save(true)} disabled={!canExport}
          title="Both current profiles with draft edits, without other slots or macros"><Download/>Save drafts (ZIP)</button>}
        {source && source !== 'file' && <button className="btn" onClick={() => setBackup(true)}
          disabled={!canExport || sticks.some(s => s.entry.gone)}><HardDriveDownload/>Back up both sticks</button>}
        {source && source !== 'file' && <button className="btn" disabled={sticks.some(s => s.entry.gone || s.entry.busy)}
          onClick={checks}>Review both checks</button>}
        {source && source !== 'file' && <button className="btn" disabled={sticks.some(s => s.entry.gone || s.entry.busy)}
          onClick={() => showCentre(true)}>Return to centre</button>}
        {source && source !== 'file' && <button className="btn" onClick={() => setReset(n => n + 1)}><RotateCcw/>Reset readings</button>}
      </div>
    </header>
    {backup && source && <Suspense fallback={<p role="status">Opening backup…</p>}>
      <PairedBackup close={() => setBackup(false)} entries={{ left: sticks[0].entry, right: sticks[1].entry }}/>
    </Suspense>}
    {centre && source && source !== 'file' && <Suspense fallback={<p role="status">Opening centre check…</p>}>
      <GladiatorCentre key={sticks.map(s => s.entry.id).join('-')} left={sticks[0].entry} right={sticks[1].entry} close={() => showCentre(false)}/>
    </Suspense>}
    {report && <CheckReport report={report} close={() => showReport(undefined)}/>}
    {error && <Notice kind="warn">{error}</Notice>}
    {!source ? <Notice>Both workspaces need a recognized Gladiator grip from the same source. Open one left and one right controller, two profiles, or the paired demo.</Notice> : <>
      <div className="dual-grid">
        {sticks.map(({ hand, options, entry }) => <section key={entry.id} className="dual-hand" aria-label={hands[hand] + ' Gladiator'}>
            <div className="spread">
              <h2>{hands[hand]}</h2>
              {options.length > 1 ? <select aria-label={hands[hand] + ' workspace'} value={entry.id}
                onChange={e => choose(source, hand, Number(e.target.value))}>
                {options.map(o => <option key={o.id} value={o.id}>#{o.id} · {o.session.name}</option>)}
              </select> : <b>#{entry.id} · {entry.session.name}</b>}
            </div>
            <Stick entry={entry} resume={resume} reset={reset} reading={hand === 'left' ? left : right}/>
          </section>)}
      </div>
      <p className="dim dual-foot">The profile in each workspace determines the hand. {source === 'file'
        ? 'Files do not identify the adapter. Drawings assume upright grips.'
        : 'Readings are independent. Select a diagram label to trace its contacts, or an axis to open its editor.'} <b>Save originals</b> uses the last read or opened files.
        {edited && ' Save drafts includes profile edits on either hand.'} Profile ZIPs leave out other slots, macro banks and game notes.</p>
    </>}
  </main>;
}

function Stick({ entry, resume, reset, reading }: { entry: OpenWorkspace; resume: Resume; reset: number; reading: Ref<Read> }) {
  const { session, profileChanged, gone, busy } = entry;
  const { hand, mount, sheet, jump, setGladiator } = entry.gladiator!;
  const { original: block, labels, productId, names, layout, name, source } = session;
  const offline = source === 'file';
  const restriction = activeRestriction(session.transport);
  const paused = !!(gone || busy || restriction || offline);
  const latest = useRef<ReportMonitor | null>(null);
  const state = useLive(paused ? null : session, reset, 'pair', undefined, latest);
  const live = paused ? null : state;
  const [active, select] = useState('trigger');
  const { groups, second, mini } = useMemo(() => gladiatorChart(block, layout?.gladiator), [block, layout?.gladiator]);
  const selected = groups.find(g => g.id === active) ?? groups.find(g => g.id === 'trigger')!;
  const controls = useMemo(() => wiring(block, productId, labels, layout, names), [block, productId, labels, layout, names]);
  const rows = useMemo(() => bindingRows(deviceReport(name, block, block, controls)), [block, name, controls]);
  const axes = useMemo(() => travelOutputs(block), [block]);
  // Capture both hands on demand, without rerendering the other stick for every packet.
  useImperativeHandle(reading, () => () => {
    const monitor = latest.current;
    if (paused || !monitor || activeRestriction(session.transport))
      throw new Error('Wait for primary input from the ' + hand + ' stick.');
    return handReading(block, layout?.gladiator, controls, monitor.snapshot());
  }, [paused, block, controls, hand, layout?.gladiator, session]);
  const lines = useMemo(() => new Map(rows.filter(row => row.kind === 'Line').map(row => [row.number, row])), [rows]);
  const last = live?.monitor.lastPress?.control;
  const held = live?.lines;
  const pressed = (key: string) => held?.has(lineOf(controls, key) ?? 0) ?? false;
  const layer = live?.shift1 ? 1 : live?.shift2 ? 2 : 0;
  const history = live?.monitor.primary;
  const buttons = live ? [...live.buttons].map(b => 'B' + b).concat(
    live.hatLabels.flatMap((label, i) => label && label !== 'Centre' && label !== '—' ? ['Hat ' + (i + 1) + ' ' + label] : [])) : [];
  const open: typeof jump = (page, n) => { jump(page, n); resume(entry.id); };
  const sim = source === 'demo' && session.transport instanceof MockStick ? session.transport : null;
  const instruction = contactTip(selected.id, second);
  const contact = (row: BindingRow) => {
    const note = layerAction(sheet(), row, layer);
    const down = held?.has(row.number);
    return <div key={row.number} className="dual-contact-row">
      <button className={'dual-contact' + (down ? ' held' : '')}
        onClick={() => open('buttons', row.number - 1)} disabled={busy}>
        <span>{row.number} · {row.control}</span>
        <span>{row.routes[layer].output}{note.action && <small>{note.review && 'Review · '}{note.action}</small>}</span>
        <ChevronRight size={15}/>
      </button>
      {sim && <button className="btn" disabled={paused || down || !live?.tail} onClick={() => sim.tap(row.number)}
        aria-label={'Tap ' + hand + ' contact ' + row.number + ' ' + row.control} title="Simulate a press and release">Tap</button>}
    </div>;
  };
  return <>
    <div className="dual-meta">
      <span>{mount === 'omni' ? 'Omni adapter' : mount ? 'Upright' : 'Mount unknown'}</span>
      <span>Diagram · {second ? 'NXT' : 'NXT EVO'} · {gripLabel(layout?.gladiator ?? premium)}</span>
      <span>{gone ? 'Disconnected' : busy ? 'Busy' : offline ? 'Offline' : restriction ? 'Paused' :
        !live ? 'Waiting for input' : live.tail ? LAYERS[layer] : 'USB outputs only'}</span>
    </div>
    {restriction && <Notice kind="warn">{restriction} <button className="link" onClick={() => open('diagnostics')}>Diagnostics</button></Notice>}
    {profileChanged && <Notice>Showing the original profile. Draft changes stay in this editor.</Notice>}
    <div className="dual-panel">
      <CompactStick groups={groups} second={second} hand={hand} mount={mount ?? 'standard'} active={selected.id} select={select} lit={pressed}/>
      <div className="dual-axes">
        {axes.map(({ i, name, max }) => {
          const value = live?.axes[i];
          const pos = (n: number) => Math.min(100, n * 100 / max);
          const low = history && pos(history.min[i]), high = history && pos(history.max[i]);
          return <button key={i} onClick={() => open('axes', i)} disabled={busy}
            aria-label={'Edit ' + hand + ' axis ' + (i + 1) + ' ' + name}>
            <span>{i + 1} · {name}</span><b>{value ?? '—'}</b>
            <span className="dual-track">
              {low !== undefined && high !== undefined && <span style={{ left: low + '%', width: (high - low) + '%' }}/>}
              {value !== undefined && <i style={{ left: pos(value) + '%' }}/>}
            </span>
            <small>{history ? history.min[i] + ' – ' + history.max[i] : '0 – ' + max}</small>
          </button>;
        })}
      </div>
    </div>
    {!offline && <div className="dual-readings">
      <span>USB output</span><b>{buttons.join(' · ') || '—'}</b>
      <span>Last press</span>{last ? <button className="link" onClick={() => open('buttons', last - 1)}>
        {last} · {controls.get(last)?.name ?? 'Contact'}<ChevronRight size={15}/></button> : <b>—</b>}
    </div>}
    <div className="dual-contacts">
      <h3>{selected.title}</h3>
      {instruction && <p className="dim">{instruction}</p>}
      {selected.rows.map(r => {
        const line = lineOf(controls, r.key);
        const row = line && lines.get(line);
        return row ? contact(row) : null;
      })}
    </div>
    {history && <TravelCheck outputs={axes} history={history} mini={mini}/>}
    {live?.tail && <ContactCheck controls={controls} groups={groups} select={select} edges={live.monitor.contactEdges}
      revision={live.monitor.contactRevision}/>}
    {live && !live.tail && <p className="dim">Contact checks need extended physical reports. USB buttons and axes are still shown.</p>}
    <div className="row dual-actions">
      <button className="btn primary" disabled={busy} onClick={() => open('stick')}>Edit {hand} stick</button>
      <GladiatorSetup session={session} set={setGladiator} disabled={busy}/>
      <button className="btn" disabled={busy} onClick={() => open('bindings')}>Binding sheet</button>
      {!offline && <button className="btn" disabled={busy || gone || !!restriction} onClick={() => open('calibrate')}>Calibration</button>}
    </div>
    {source === 'demo' && !paused && <DemoPad session={session}/>}
  </>;
}

function contactTip(group: string, second: boolean) {
  if (group === 'sw1' && !second)
    return 'Move the spring-loaded switch up and down. Let it return to centre after each movement.';
  if (group === 'en' || group === 'sw1') return 'Turn the rotary encoder in both directions. A step can change both contacts.';
  if (group === 'rapid') return 'Push the extra trigger up and pull it down. Release it between directions.';
  if (group === 'trigger') return 'Squeeze through the first and second stages, then release fully.';
}

// Motion can redraw both diagrams every frame. Rebuild the checklist only
// when the layout changes or a new edge has been observed for a contact.
const ContactCheck = memo(function ContactCheck({ groups, controls, select, edges }: {
  groups: GroupDef[]; controls: Map<number, Control>; select: (id: string) => void;
  edges: Uint8Array; revision: number;
}) {
  const [all, showAll] = useState(false);
  let total = 0, done = 0;
  const rows = groups.map(g => {
    const contacts = g.rows.flatMap(r => {
      const line = lineOf(controls, r.key);
      if (line === null) return [];
      const seen = edges[line - 1];
      total++;
      if (seen === 3) done++;
      if (seen === 3 && !all) return [];
      return [<span key={r.key} className={seen === 3 ? 'checked' : ''}>
        {line} · {controls.get(line)?.custom ? controls.get(line)!.name : r.label}
        <small>{contactStates[seen]}</small>
      </span>];
    });
    return contacts.length ? <div key={g.id}>
      <button className="link" onClick={() => select(g.id)}>{g.title}</button>
      <div className="contact-grid">{contacts}</div>
    </div> : null;
  });
  return <details className="contact-check">
    <summary>Contact check · {done} of {total} changed both ways</summary>
    <p className="dim">Press and release each control. Exercise both trigger stages and turn each dial both ways. Some contacts depend on the mode or installed parts. An unchanged line alone doesn’t mean a fault.</p>
    <div className="spread">
      <span>{done === total ? 'All listed contacts changed both ways.' : (total - done) + ' still to check'}</span>
      <button className="link" onClick={() => showAll(!all)}>{all ? 'Show remaining' : 'Show all contacts'}</button>
    </div>
    {rows}
  </details>;
});
