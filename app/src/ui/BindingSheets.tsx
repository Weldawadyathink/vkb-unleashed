import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Download, FileDown, ImageDown, Printer } from 'lucide-react';
import type { Editor } from '../App';
import { bindingCsv, bindingRows, editBinding, filterRows, LAYERS, needsReview, NOTE_LIMIT, TITLE_LIMIT,
  type BindingRow, type Route, type SheetFilter } from '../core/bindings';
import { chartFits } from '../core/chart';
import { stickModel } from '../core/identity';
import { hardwarePanels } from '../core/panels';
import { deviceReport } from '../core/report';
import { download, sameConfig, slug, type Session } from '../session';
import { BindingDiagram, diagramPng } from './BindingDiagram';
import { PanelSheet } from './PanelSheet';
import { BindingTable } from './BindingTable';
import { DemoPad } from './DemoPad';
import { exportSheet, SaveSheet, SheetLibrary } from './SheetLibrary';
import { Follow } from './useLive';
import type { BindingDraft } from './useBindingDraft';
import { messageOf, Notice, Toggle } from './shared';
import './report.css';
import './bindings.css';

const DiagramTransfer = lazy(() => import('./DiagramTransfer'));
const DcsImport = lazy(() => import('./DcsImport'));

export function BindingSheets({ draft, session, ed }: { draft: BindingDraft; session: Session; ed: Editor }) {
  const rows = useMemo(() => bindingRows(deviceReport(session.name, ed.block, ed.original, ed.controls)),
    [ed.block, ed.original, ed.controls, session.name]);
  const supportsDiagram = useMemo(() => chartFits(ed.controls), [ed.controls]);
  const model = stickModel(ed.block, session.productId);
  const panels = useMemo(() => hardwarePanels(ed.block, ed.controls, session.layout), [ed.block, ed.controls, session.layout]);
  const jump = (row: BindingRow) => ed.go(row.kind === 'Axis' ? 'axes' : 'buttons', row.number - 1);
  return <BindingPage block={ed.block} rows={rows} draft={draft} name={session.name} dirty={!sameConfig(ed.original, ed.block)} jump={jump}
    visuals={{ session, model, supportsDiagram, panels, controls: ed.controls }}/>;
}

type Visuals = { session: Session; model: ReturnType<typeof stickModel>; supportsDiagram: boolean;
  panels: ReturnType<typeof hardwarePanels>; controls: Editor['controls'] };

export function BindingPage({ block, draft, name, dirty, jump, rows, visuals, watch }: {
  block: Uint8Array; draft: BindingDraft; name: string; dirty: boolean; jump: (row: BindingRow) => void; rows: BindingRow[]; visuals?: Visuals;
  watch?: (press: (line: number) => void) => ReactNode;
}) {
  const { session, supportsDiagram, panels = [] } = visuals ?? {};
  const canFollow = !!(session?.transport || watch);
  const { sheet } = draft;
  const [filter, show] = useState<SheetFilter>('active');
  const [query, search] = useState('');
  const [follow, listen] = useState(false);
  const [layer, select] = useState(0);
  const [withShifts, expand] = useState<boolean>();
  const [picture, diagram] = useState('');
  const [error, warn] = useState(''), [notice, note] = useState('');
  const [busy, wait] = useState(false);
  const drawing = useRef<SVGSVGElement>(null);
  const article = useRef<HTMLElement>(null);
  const [target, focus] = useState<string>();
  const current = useRef(draft);
  current.current = draft;

  const review = useMemo(() => rows.flatMap(r => r.routes).filter(r => needsReview(sheet, r)).length, [rows, sheet.actions]);
  const mapped = useMemo(() => rows.some(r => r.active && r.routes.some(x => x.output !== r.routes[0].output)), [rows]);
  const shifted = Object.keys(sheet.actions).some(key => /\.[12]$/.test(key));
  const shifts = withShifts ?? (shifted || mapped);
  const panel = panels.find(p => p.id === picture);
  const stick = supportsDiagram && picture === 'stick';
  const illustrated = stick || !!panel;
  const result = useMemo(() => filterRows(rows, sheet, filter, query), [rows, sheet.actions, filter, query]);
  const shown = useRef(result);
  shown.current = result;

  useEffect(() => {
    if (!target) return;
    const input = article.current?.querySelector<HTMLInputElement>('input[data-key="' + target + '"]');
    input?.focus({ preventScroll: true }); input?.select();
    input?.scrollIntoView({ block: 'center', inline: 'nearest' });
    focus(undefined);
  }, [target]);
  const choose = (key: string) => {
    if (document.querySelector('dialog[open]')) return;
    if (/\.[12]$/.test(key)) expand(true);
    search(''); show('all'); diagram('');
    focus(key);
  };
  const press = (line: number) => choose('b' + line + '.' + (shifts ? layer : 0));
  useEffect(() => { if (!canFollow) listen(false); }, [canFollow]);
  const edit = useCallback((route: Route, action: string, accept = false) => {
    const d = current.current;
    d.edit(editBinding(d.sheet, route, action, accept), accept ? '' : route.key);
    note('');
  }, []);
  const advance = useCallback((route: Route) => {
    const group = shown.current.filter(row => row.routes[0].key[0] === route.key[0]);
    const i = group.findIndex(row => row.routes[route.layer].key === route.key);
    if (i >= 0) focus(group[i + 1]?.routes[route.layer].key);
  }, []);
  const filename = slug(sheet.title || name) + '-bindings';
  const illustratedName = filename + (panel ? '-' + slug(panel.name) : '') + '-' + slug(LAYERS[layer]);
  const pdf = window.unleashed?.reportPdf;
  const generate = async (kind: 'png' | 'pdf' | 'json' | 'csv') => {
    if (busy) return;
    warn(''); wait(true);
    try {
      if (kind === 'json') exportSheet(sheet);
      if (kind === 'csv') download(filename + '.csv', new TextEncoder().encode(bindingCsv(sheet, result, shifts)), 'text/csv;charset=utf-8');
      if (kind === 'png' && drawing.current)
        download(illustratedName + '.png', await diagramPng(drawing.current), 'image/png');
      if (kind === 'pdf') {
        await document.fonts.ready;
        if (pdf) {
          const data = await pdf();
          if (!data?.length) throw new Error('The PDF could not be created.');
          download((illustrated ? illustratedName : filename) + '.pdf', data, 'application/pdf');
        } else window.print();
      }
    } catch (e) { warn(messageOf(e)); }
    finally { wait(false); }
  };
  const reset = () => { show('active'); search(''); select(0); expand(undefined); diagram(''); warn(''); note(''); };
  function imported(next: typeof sheet) {
    draft.edit(next); draft.show(undefined); reset(); show('actions'); listen(false);
  }
  const shiftsToggle = (v: boolean) => { expand(v); if (!v) select(0); };
  const actions = Object.keys(sheet.actions).length;
  return <article ref={article} className={'device-report binding-sheet' + (illustrated ? ' illustrated' : '')}>
    <div className="sheet-ui">
      <div className="spread document-head">
        <div>
          <h2>{visuals ? name : 'Game bindings'}</h2>
          <p className="dim">{dirty ? 'Editor draft' : 'Current profile'} · {actions} game {actions === 1 ? 'action' : 'actions'} · {draft.dirty ? 'Unsaved sheet' : draft.saved ? 'Saved locally' : 'New sheet'}</p>
        </div>
        <div className="row report-actions">
          <button className="btn" disabled={busy} onClick={() => void generate('json')}><Download/>Export JSON</button>
          {illustrated ? <button className="btn" disabled={busy} onClick={() => void generate('png')}><ImageDown/>Save PNG</button> :
            <button className="btn" disabled={busy || !result.length} onClick={() => void generate('csv')}><Download/>CSV</button>}
          <button className="btn primary" disabled={busy || (!illustrated && !result.length)} onClick={() => void generate('pdf')}>
            {pdf ? <><FileDown/>Save PDF</> : <><Printer/>Print / PDF</>}</button>
        </div>
      </div>
      <div className="panel sheet-options">
        <div className="sheet-meta">
          <label className="stack">Sheet title
            <input value={sheet.title} maxLength={TITLE_LIMIT} placeholder="Game, aircraft or role" onChange={e => {
              draft.edit({ ...sheet, title: e.target.value }, 'title'); note('');
            }}/></label>
          <label className="stack">Notes
            <textarea rows={1} value={sheet.notes} maxLength={NOTE_LIMIT} placeholder="Mode switches, setup reminders…" onChange={e => {
              draft.edit({ ...sheet, notes: e.target.value }, 'notes'); note('');
            }}/></label>
        </div>
        <p className="dim small">Record the actions you assigned in your game. This sheet stays separate from the game and controller settings.
          {' '}<button className="link" onClick={() => draft.show('library')}>Open or import a sheet</button>
          {' · '}<button className="link" onClick={() => draft.show('dcs')}>Import DCS bindings</button>
          {' · '}<button className="link" onClick={() => draft.show('diagram')}>VKB diagram INI</button></p>
      </div>
      {notice && !draft.dirty && <Notice kind="ok">{notice}</Notice>}
      {error && <Notice kind="warn">{error}</Notice>}
      {!!review && <Notice kind="warn">{review} {review === 1 ? 'action has' : 'actions have'} a different control or output in this profile.{' '}
        <button className="link" onClick={() => { show('review'); search(''); expand(true); diagram(''); }}>Review bindings</button></Notice>}
      <div className="spread sheet-tools">
        {(supportsDiagram || !!panels.length) && <div className="seg">
          <button aria-pressed={!illustrated} className={!illustrated ? 'on' : ''} onClick={() => diagram('')}>Table</button>
          {supportsDiagram && <button aria-pressed={stick} className={stick ? 'on' : ''} onClick={() => diagram('stick')}>Stick diagram</button>}
          {!!panels.length && <button aria-pressed={!!panel} className={panel ? 'on' : ''} onClick={() => diagram(panel?.id ?? panels[0].id)}>Panel diagram</button>}
        </div>}
        {panel && panels.length > 1 && <select value={panel.id} onChange={e => diagram(e.target.value)} aria-label="Diagram panel">
          {panels.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>}
        {illustrated ? <select value={layer} onChange={e => select(Number(e.target.value))} aria-label="Diagram layer">
          {LAYERS.map((name, i) => <option key={name} value={i}>{name}</option>)}
        </select> : <>
          <input type="search" aria-label="Search bindings" placeholder="Control, output or game action"
            value={query} onChange={e => search(e.target.value)}/>
          <select aria-label="Controls to show" value={filter} onChange={e => show(e.target.value as SheetFilter)}>
            <option value="active">In use</option><option value="actions">With actions</option>
            <option value="review">Needs review</option><option value="all">All controls</option>
          </select>
          <Toggle checked={shifts} set={shiftsToggle} label="Shift layers"/>
          {canFollow && <Toggle checked={follow} set={listen} label="Select by pressing a control"/>}
        </>}
      </div>
      {!illustrated && follow && canFollow && <div className="row follow-binding">
        <label className="row">Select on
          <select value={shifts ? layer : 0} disabled={!shifts} onChange={e => select(Number(e.target.value))}>
            {LAYERS.map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select>
        </label>
        <span className="dim small">Press a physical button to jump to its line and clear the filters.</span>
        {!draft.dialog && !busy && (session ? <Follow session={session} select={press}/> : watch?.(press))}
        {session && <DemoPad session={session}/>}
      </div>}
      <p className="dim small">{panel
        ? 'Select a panel control or row to edit its game action. Printing and PNG use this panel and layer. Use the table for full notes and additional controls.'
        : illustrated ? 'Choose a row to edit it. The diagram follows the grip and base selected on the control map. Long labels are shortened. Use the table for full notes and expansion modules.'
        : 'Enter moves down a column. Select a control name to edit the profile. Printing and CSV use the visible rows and layers. JSON keeps the entire sheet.'}</p>
      {!shifts && shifted && !illustrated && <p className="dim small">Some actions are hidden. <button className="link" onClick={() => expand(true)}>Show Shift layers</button></p>}
    </div>
    {illustrated ? <div className="diagram-paper">
      {panel ? <PanelSheet panel={panel} drawing={drawing} rows={rows} sheet={sheet} layer={layer} choose={choose}/> :
      <BindingDiagram block={visuals!.session.original} parts={visuals!.session.layout?.gladiator} drawing={drawing} rows={rows} sheet={sheet} hand={visuals!.model.hand ?? 'right'} mount={visuals!.model.mount ?? 'standard'}
        controls={visuals!.controls} layer={layer} choose={choose}/>}
    </div> : <>
      <div className="print-filters"><h2>{sheet.title || 'Binding sheet'}</h2>
        {name} · {dirty ? 'Editor draft' : 'Current profile'} · {result.length} {result.length === 1 ? 'control' : 'controls'} · {shifts ? 'All layers' : 'Normal layer'}
        {query.trim() && ' · Filtered by “' + query.trim() + '”'}
        {sheet.notes && <p className="sheet-notes">{sheet.notes}</p>}</div>
      {!result.length && <div className="panel empty"><h3>No matching controls</h3>
        <button className="link" onClick={reset}>Reset filters</button></div>}
      <BindingTable rows={result} sheet={sheet} shifts={shifts} edit={edit} advance={advance} jump={jump}/>
    </>}
    {draft.dialog === 'dcs' && <Suspense fallback={<p role="status">Opening DCS import…</p>}>
      <DcsImport rows={rows} block={block} sheet={sheet} close={() => draft.show(undefined)}
        done={imported}/>
    </Suspense>}
    {draft.dialog === 'diagram' && <Suspense fallback={<p role="status">Opening diagram labels…</p>}>
      <DiagramTransfer rows={rows} sheet={sheet} close={() => draft.show(undefined)} done={imported}/>
    </Suspense>}
    {draft.dialog === 'save' && <SaveSheet draft={draft} device={name} done={note}/>}
    {draft.dialog === 'library' && <SheetLibrary draft={draft} rows={rows} opened={reset}/>}
  </article>;
}
