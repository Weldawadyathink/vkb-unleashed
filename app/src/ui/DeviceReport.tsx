import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { Download, FileDown, Printer } from 'lucide-react';
import type { Editor } from '../App';
import { CLASSIC_SIZE } from '../core/block';
import { deviceReport, filterReport, REPORT_SECTIONS, reportCsv, type DeviceReport as Report, type Scope } from '../core/report';
import { detentLayout } from '../core/detents';
import type { CheckProps } from './ProfileCheck';
import { wiring } from '../core/wiring';
import { download, sameConfig, slug, type Session } from '../session';
import { messageOf, Notice, Toggle } from './shared';
import { MobiFlight } from './MobiFlight';
import './report.css';

const ProfileCheck = lazy(() => import('./ProfileCheck'));
const sections = Object.keys(REPORT_SECTIONS) as (keyof typeof REPORT_SECTIONS)[];
const count = (n: number) => <span className="pill">{n}</span>;
const mark = (changed: boolean) => changed && <span className="edited-mark" aria-label="Edited">*</span>;

export function DeviceReport({ ed, session }: { ed: Editor; session: Session }) {
  const [stored, showStored] = useState(false);
  const [mobi, showMobi] = useState(false);
  const dirty = !sameConfig(ed.original, ed.block);
  const draft = dirty && !stored;
  const block = draft ? ed.block : ed.original;
  const controls = useMemo(() => draft || !dirty ? ed.controls : wiring(ed.original, session.productId, session.labels, session.layout, session.names),
    [session.productId, session.labels, session.layout, session.names, draft, dirty, ed.controls, ed.original]);
  const report = useMemo(() => deviceReport(session.name, block, ed.original, controls), [session.name, block, ed.original, controls]);
  return <>
    <AssignmentReport report={report} source={session.source} dirty={dirty} stored={stored} showStored={showStored}
      includeLogic={block.length !== CLASSIC_SIZE} editButton={i => ed.go('buttons', i)} editAxis={i => ed.go('axes', i)}
      bindings={() => ed.go('bindings')} names={() => ed.rename(1)}
      check={{ selected: block, original: ed.original, layout: session.offlineDetents ?? detentLayout(session.productId, session.name),
        open({ section, index, record }) {
          switch (section) {
            case 'device': return ed.go('device', index, { record });
            case 'logic': return ed.go('buttons', undefined, { tab: 1, record: index });
            case 'contact': case 'output': return ed.go('buttons', index);
            case 'light': return ed.go('leds', index);
            case 'input': return ed.go('axes', undefined, { tab: 1, record: index });
            case 'axis': return ed.go('axes', index);
            case 'zones': return ed.go('axes', index, { tab: 3 });
          }
        } }}
      extra={busy => <button className="btn" onClick={() => showMobi(true)} disabled={busy}>MobiFlight definition</button>}/>
    {mobi && <MobiFlight session={session} b={block} controls={controls} draft={draft} close={() => showMobi(false)}/>}
  </>;
}

type ReportProps = {
  check: CheckProps;
  report: Report; source: Session['source']; dirty: boolean; stored: boolean; showStored: (stored: boolean) => void;
  includeLogic: boolean; editButton: (index: number, tab: number) => void; editAxis: (index: number) => void;
  editRule?: (index: number) => void; bindings?: () => void; names?: () => void; extra?: (busy: boolean) => ReactNode;
};

export function AssignmentReport({ report, source, dirty, stored, showStored, includeLogic, editButton, editAxis,
  editRule, bindings, names, extra, check }: ReportProps) {
  const [checking, inspect] = useState(false);
  const draft = dirty && !stored;
  const v20 = report.format === 'V20';
  const [requested, filter] = useState<Scope>('used');
  const [query, search] = useState('');
  const [details, expand] = useState(false);
  const [included, include] = useState(sections);
  const [error, warn] = useState(''), [busy, wait] = useState(false);
  const scope = requested === 'edited' && !draft ? 'used' : requested;
  const data = useMemo(() => filterReport(report, scope, query, included), [report, scope, query, included]);
  const total = data.buttons.length + data.axes.length + data.logic.length;
  const filename = slug(report.name) + (draft ? '-draft' : '') + '-assignments';
  const pdf = window.unleashed?.reportPdf;
  const exportPdf = async () => {
    if (!pdf || busy) return;
    warn(''); wait(true);
    try {
      await document.fonts.ready;
      const bytes = await pdf();
      if (!bytes?.length) throw new Error('The PDF could not be created.');
      download(filename + '.pdf', bytes, 'application/pdf');
    } catch (e) { warn(messageOf(e)); }
    finally { wait(false); }
  };
  const exportText = (ext: 'csv' | 'json') => {
    const file = ext === 'csv' ? reportCsv(data) : JSON.stringify({ ...data, draft, scope }, null, 2);
    download(filename + '.' + ext, new TextEncoder().encode(file), ext === 'csv' ? 'text/csv;charset=utf-8' : 'application/json');
  };
  return <article className="device-report">
    <div className="spread document-head">
      <div><h2>{report.name}</h2>
        <p className="dim">{v20 && 'V20 · '}Firmware {data.firmware} · {source === 'demo' && 'Demo · '}
          {draft ? 'Editor draft' : source === 'demo' ? 'Original example' : source === 'file' ? 'Opened profile' : 'Last device read'} · {total} records</p></div>
      <div className="row report-actions">
        {bindings && <button className="btn" disabled={busy} onClick={bindings}>Record game actions</button>}
        {names && <button className="btn" disabled={busy} onClick={names}>Control names</button>}
        <button className="btn" disabled={!total || busy} onClick={() => exportText('csv')}><Download/>Export CSV</button>
        <button className="btn" disabled={!total || busy} onClick={() => exportText('json')}><Download/>JSON</button>
        {pdf ? <button className="btn primary" disabled={!total || busy} onClick={exportPdf}><FileDown/>{busy ? 'Creating PDF…' : 'Save PDF'}</button> :
          <button className="btn primary" disabled={!total} onClick={() => window.print()}><Printer/>Print / PDF</button>}
      </div>
    </div>
    <div className="panel report-filters">
      <div className="spread">
        <input type="search" aria-label="Search report" value={query} onChange={e => search(e.target.value)} placeholder="Find a control, output or function"/>
        <div className="row">
          {dirty && <Toggle checked={stored} label="Show original" set={v => { showStored(v); if (v && scope === 'edited') filter('used'); }}/>}
          <select aria-label="Records to include" value={scope} onChange={e => filter(e.target.value as Scope)}>
            <option value="used">In use</option><option value="all">All records</option>
            {draft && <option value="edited">Edited records</option>}
          </select>
        </div>
      </div>
      <div className="row">
        {sections.filter(key => key !== 'logic' || includeLogic).map(key => <Toggle key={key} label={REPORT_SECTIONS[key]} checked={included.includes(key)}
          set={yes => include(yes ? [...included, key] : included.filter(k => k !== key))}/>)}
        <Toggle label="Function details" checked={details} set={expand}/>
      </div>
      <div className="spread">
        <p className="dim small">Select a line or axis to edit it. Report exports follow the filters. CSV and JSON include function details.</p>
        <div className="row">
          <button className="btn" disabled={busy} onClick={() => inspect(true)}>Check profile</button>
          {extra?.(busy)}
        </div>
      </div>
    </div>
    {checking && <Suspense fallback={<p role="status">Checking profile…</p>}>
      <ProfileCheck {...check} close={() => inspect(false)}/>
    </Suspense>}
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="print-filters">VKB Unleashed · Device report · {scope === 'all' ? 'All records' : scope === 'used' ? 'In use' : 'Edited records'}
      {query.trim() && ' · Filtered by “' + query.trim() + '”'}</div>
    {draft && <p className="draft-note">* Edited since opening the profile or reading the controller.</p>}
    {!total && <div className="panel empty"><h3>No matching records</h3>
      <button className="link" onClick={() => { search(''); filter('used'); include(sections); }}>Reset filters</button></div>}
    {!!data.buttons.length && <section className="panel">
      <h3>Button assignments {count(data.buttons.length)}</h3>
      <div className="table-scroll"><table className="lines" aria-label="Button assignments">
        <thead><tr><th>Line</th><th>Control</th><th>Physical function</th>{v20 && <th>Virtual function</th>}<th>Logical output</th><th>Normal</th><th>Shift 1</th><th>Shift 2</th></tr></thead>
        <tbody>{data.buttons.map(r => <tr key={r.number}>
          <td><button className="link" aria-label={'Edit line ' + r.number} onClick={() => editButton(r.number - 1, 0)}>{r.number}</button>{mark(r.changed)}</td>
          <td>{r.control || '—'}{r.source && <small>{r.source}</small>}</td>
          <td>{v20 ? <button className="link" aria-label={'Edit physical contact ' + r.number} onClick={() => editButton(r.number - 1, 1)}>{r.physical}</button> : r.physical}{details && r.details && <small>{r.details}</small>}</td>
          {v20 && <td><button className="link" aria-label={'Edit virtual line ' + r.number} onClick={() => editButton(r.number - 1, 2)}>{r.virtual}</button></td>}
          <td>{r.logical}</td><td>{r.normal}</td><td>{r.shift1 || '—'}</td><td>{r.shift2 || '—'}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="dim small">{v20 ? 'Each row groups records with the same line number. Normal and Shift trace direct button routes. A dash means no separate Shift route is shown.' :
        'A dash under Shift means the normal action is unchanged.'} Advanced functions can depend on timing, logic and the controller state.</p>
    </section>}
    {!!data.axes.length && <section className="panel">
      <h3>Axis assignments {count(data.axes.length)}</h3>
      <div className="table-scroll"><table className="lines" aria-label="Axis assignments">
        <thead><tr><th>Axis</th><th>Output</th><th>{v20 ? 'Virtual input' : 'Sensor'}</th><th>Precision</th><th>Deadzone</th><th>Anti-deadzone</th><th>Response</th></tr></thead>
        <tbody>{data.axes.map(r => <tr key={r.number}>
          <td><button className="link" aria-label={'Edit axis ' + r.number} onClick={() => editAxis(r.number - 1)}>{r.number}</button>{mark(r.changed)}</td>
          <td>{r.usage}{r.mode && <small>{r.mode}</small>}</td>
          <td>{r.sensor}</td><td>{r.precision}</td><td>{r.deadzone}</td><td>{r.anti}</td><td>{r.curve}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    {!!data.logic.length && <section className="panel">
      <h3>Boolean logic {count(data.logic.length)}</h3>
      <div className="table-scroll"><table className="lines" aria-label="Boolean logic">
        <thead><tr><th>Rule</th><th>Function</th><th>Inputs</th><th>Output</th></tr></thead>
        <tbody>{data.logic.map(r => <tr key={r.number}>
          <td>{editRule ? <button className="link" aria-label={'Edit Boolean record ' + r.number} onClick={() => editRule(r.number - 1)}>{r.number}</button> : r.number}{mark(r.changed)}</td><td>{r.operation}</td><td>{r.input}</td>
          <td>{r.output}{details && r.options && <small>{r.options}</small>}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
  </article>;
}
