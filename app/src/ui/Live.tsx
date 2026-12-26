import { useEffect, useMemo, useState } from 'react';
import { Circle, Download, Pause, Play, RotateCcw } from 'lucide-react';
import type { Editor } from '../App';
import { axisInfo, CAPTURE_LIMIT, type AxisHistory, type LiveState } from '../core/input';
import { download, type Session } from '../session';
import { DescriptorDownload } from './HidView';
import { Notice, range, SelectField } from './shared';
import { useLive } from './useLive';
import { DemoPad } from './DemoPad';
import { Reports } from './Reports';

export { parseInput, parseAfter, type LiveState } from '../core/input';

const colours = ['#5de3cb', '#89bdff', '#ffbc82', '#dc9dff', '#d0e577', '#ff9097', '#85e1ff', '#edeceb'];
const tabs = ['Axes', 'Buttons', 'Events', 'Reports'];

export function Live({ ed, session }: { ed: Editor; session: Session }) {
  const [tab, setTab] = useState(0);
  const [reset, setReset] = useState(0);
  const [report, plot] = useState(1);
  const [paused, pause] = useState(false);
  const [, redraw] = useState(0);
  const state = useLive(paused ? null : session, reset, 'detailed', ed.original);
  const [snapshot, freeze] = useState<LiveState | null>(null);
  const live = paused ? snapshot : state;
  const monitor = live?.monitor;
  const layout = monitor?.capture.length ? session.transport?.inputLayout : undefined;
  if (!session.transport?.onInput) return <Notice>Connect a controller or try the demo to test live inputs. Offline files contain settings only.</Notice>;
  return <>
    <DemoPad session={session}/>
    <div className="spread">
      <div className="seg">{tabs.map((name, i) => <button key={name} className={tab === i ? 'on' : ''} onClick={() => setTab(i)}>{name}</button>)}</div>
      <div className="row">
        <span className="dim small" aria-label="Report rate">{paused ? 'Paused' : (monitor?.rate ?? 0) + ' reports/s'} · {live?.reports ?? 0} total</span>
        <button className="btn" disabled={!!monitor?.recording} onClick={() => {
          if (!paused) freeze(state);
          else freeze(null);
          pause(!paused);
        }}>{paused ? <><Play/>Resume fresh</> : <><Pause/>Pause</>}</button>
        <button className="icon-btn" title="Reset statistics" aria-label="Reset statistics" disabled={paused || !!monitor?.recording}
          onClick={() => { if (!monitor?.capture.length || confirm('Clear the captured reports and statistics?')) setReset(n => n + 1); }}><RotateCcw/></button>
      </div>
    </div>
    {monitor && <div className="spread capture-bar">
      <div className="row"><button className="btn" disabled={paused} onClick={() => {
        if (monitor.recording) monitor.recording = false;
        else if (!monitor.capture.length || confirm('Start over and clear the previous capture?')) monitor.startCapture();
        redraw(n => n + 1);
      }}><Circle size={12} fill={monitor.recording ? 'currentColor' : 'none'}/>{monitor.recording ? 'Stop capture' : 'Capture input'}</button>
        {monitor.capture.length > 0 && <button className="btn" disabled={monitor.recording} onClick={() =>
          download('vkb-input.csv', new TextEncoder().encode(monitor.csv()), 'text/csv')}><Download/>CSV · {monitor.capture.length}</button>}
        {layout && <DescriptorDownload device={layout} label="Descriptor JSON" disabled={monitor.recording}/>}
      </div>
      {layout &&
        <small>Open the descriptor and CSV together in Replay to use this controller’s input ranges.</small>}
      <small>Up to {CAPTURE_LIMIT.toLocaleString()} reports, including any keyboard inputs. Save before resetting, resuming or leaving.</small>
    </div>}
    {monitor && monitor.rejected > 0 && <Notice kind="warn">Ignored {monitor.rejected} incomplete or invalid reports.</Notice>}
    {!live ? <div className="panel empty"><h3>Waiting for input</h3><p>Move the controller or press a button to begin.</p></div> :
      tab === 3 ? <Reports live={live}/> :
      tab === 2 ? <Events live={live} ed={ed}/> :
      !monitor?.joystickCount && (tab === 1 || !monitor?.additional.size) ? <Notice>Waiting for joystick report 0x01. See Reports for other inputs.</Notice> :
      tab === 1 ? <Buttons live={live} ed={ed}/> : <AxisView live={live} block={ed.original} selected={report} plot={plot} paused={paused}/>}
  </>;
}

export function AxisBars({ block, history, all = true }: { block: Uint8Array; history: AxisHistory; all?: boolean }) {
  return <div className="axis-bars">{history.indices.map((n, i) => {
    const v = history.latest[i], a = axisInfo(block, n);
    if (!all && !a.enabled) return null;
    const pct = Math.min(100, v * 100 / a.max), { max, min } = history;
    return <div key={i} className={'signal ' + (a.enabled ? '' : 'disabled')}>
      <span><i style={{ background: colours[i] }}/>{n + 1} · {a.name}</span>
      <span className="meter" role="meter" aria-label={a.name} aria-valuemin={0} aria-valuemax={Math.max(v, a.max)} aria-valuenow={v}>
        <i style={{ left: Math.min(100, min[i] * 100 / a.max) + '%', width: Math.max(0, max[i] - min[i]) * 100 / a.max + '%', background: colours[i] }}/>
        <b style={{ width: pct + '%', background: colours[i] }}/>
      </span><code>{v}</code><small>{pct.toFixed(1)}%</small>
    </div>;
  })}</div>;
}

function AxisView({ block, live, selected, plot, paused }: {
  block: Uint8Array; live: LiveState; selected: number; plot: (id: number) => void; paused: boolean;
}) {
  const { primary, additional } = live.monitor;
  const id = additional.has(selected) ? selected : 1;
  const history = additional.get(id) ?? primary;
  const [stopped, setStopped] = useState(false);
  useEffect(() => {
    if (paused || !additional.size) return;
    const check = () => setStopped(history.count > 0 && performance.now() - history.lastTime > 1500);
    check();
    const timer = setInterval(check, 500);
    return () => clearInterval(timer);
  }, [paused, additional, history]);
  return <>
    {!!additional.size && <div className="spread">
      <div className="row" role="group" aria-label="Joystick plots">
        {[1, ...additional.keys()].map(report => <button key={report} className={'btn compact' + (report === id ? ' primary' : '')}
          aria-pressed={report === id} onClick={() => plot(report)}>Report {report}</button>)}
      </div>
      <small>Report {id} · {history.count} {history.count === 1 ? 'sample' : 'samples'}{(paused || stopped) && ' · Paused'}</small>
    </div>}
    {history.count ? <Axes key={id} block={block} history={history} hats={id === 1 ? live.hatLabels : undefined}/> :
      <Notice>Waiting for joystick report {id}. Move a control on this joystick.</Notice>}
  </>;
}

function Axes({ block, history, hats }: { block: Uint8Array; history: AxisHistory; hats?: string[] }) {
  const [x, setX] = useState(0), [y, setY] = useState(history.indices.length > 1 ? 1 : 0), [duration, setDuration] = useState(5);
  const info = useMemo(() => history.indices.map(n => axisInfo(block, n)), [block, history]);
  const names = info.map((a, i) => history.indices[i] + 1 + ' · ' + a.name);
  const pos = (v: number, i: number) => Math.min(1, Math.max(0, v / info[i].max));
  const trace = ['', ''];
  const trail: string[] = [];
  history.traceOver(duration * 1000, (age, data, off) => {
    const p = pos(data[off + x], x), q = pos(data[off + y], y);
    const t = (800 - age * 0.8 / duration).toFixed(1);
    trace[0] += t + ',' + Math.round((1 - p) * 172) + ' ';
    trace[1] += t + ',' + Math.round((1 - q) * 172) + ' ';
    trail.push(Math.round(p * 220) + ',' + Math.round(q * 220));
  });
  return <>
    <div className="monitor-axes">
      <section className="panel"><h2>Axis output</h2>
        <AxisBars block={block} history={history}/>
        {hats && <div className="hats">{hats.map((v, n) => <div key={n}><small>Hat {n + 1}</small><b>{v}</b></div>)}</div>}
      </section>
      <section className="panel plane">
        <div className="axis-pair">
          <SelectField label="X" choices={names} value={x} set={setX}/>
          <SelectField label="Y" choices={names} value={y} set={setY}/>
        </div>
        <svg viewBox="-6 -6 232 232" role="img" aria-label="Two-axis position trace">
          <rect className="scope" width={220} height={220}/>
          <path d="M0 110H220M110 0V220" className="grid"/>
          <circle cx={110} cy={110} r={109} className="grid"/><circle cx={110} cy={110} r={55} className="grid"/>
          <polyline points={trail.join(' ')} fill="none" stroke="var(--accent-2)" strokeWidth="1.3"/>
          <circle cx={pos(history.latest[x], x) * 220} cy={pos(history.latest[y], y) * 220} r={5} fill="var(--accent)"/>
        </svg>
        <small>Position · positive Y points down</small>
      </section>
    </div>
    <section className="panel history-plot">
      <div className="spread">
        <div className="row"><b style={{ color: colours[x] }}>{names[x]}</b><b style={{ color: colours[y] }}>{names[y]}</b></div>
        <div className="seg">{[2, 5, 10].map(n => <button key={n} className={duration === n ? 'on' : ''} onClick={() => setDuration(n)}>{n} s</button>)}</div>
      </div>
      <svg viewBox="0 -3 800 178" role="img" aria-label="Axis history" preserveAspectRatio="none">
        <path d="M0 0H800 M0 86H800 M0 172H800 M160 0V172M320 0V172M480 0V172M640 0V172" className="grid"/>
        {trace.map((points, i) => <polyline key={i} points={points} fill="none" stroke={colours[i ? y : x]} strokeWidth={1.6} vectorEffect="non-scaling-stroke"/>)}
      </svg>
    </section>
    <section className="panel">
      <h2>Travel and stability</h2>
      <p className="dim">Reset statistics with the controller at rest to measure jitter. Standard deviation is in axis counts.</p>
      <div className="table-scroll"><table className="lines"><thead><tr><th>Axis</th><th>Minimum</th><th>Maximum</th><th>Span</th><th>Mean</th><th>Std. dev.</th></tr></thead>
        <tbody>{info.map((a, i) => <tr key={i}><td>{names[i]}</td><td>{history.min[i]}</td><td>{history.max[i]}</td>
          <td>{((history.max[i] - history.min[i]) * 100 / a.max).toFixed(1)}%</td>
          <td>{history.mean[i].toFixed(1)}</td><td>{Math.sqrt(history.squared[i] / history.count).toFixed(2)}</td>
        </tr>)}</tbody>
      </table></div>
    </section>
  </>;
}

function Buttons({ live, ed }: { live: LiveState; ed: Editor }) {
  const [layer, setLayer] = useState(0), [focus, select] = useState(1);
  const mask = [live.buttons, live.tail ? live.lines : null, live.after, live.logical][layer];
  const counts = [live.monitor.presses, live.monitor.physicalPresses][layer];
  const active = mask ? Array.from(mask) : [];
  return <>
    <section className="panel">
      <div className="spread"><h2>Button tester</h2>
        <div className="seg">{['Joystick', 'Physical', 'Virtual', 'Logical'].map((s, i) => <button key={s} className={i === layer ? 'on' : ''} onClick={() => setLayer(i)}>{s}</button>)}</div></div>
      {mask ? <>
        <p className="dim">Held <b>{active.join(', ') || 'None'}</b> {counts && <> · Tested <b>{counts.filter(Boolean).length} / 128</b></>}</p>
        <div className="tester">{range(128).map(i => <button key={i} aria-pressed={mask.has(i + 1)} onClick={() => select(i + 1)}
          aria-label={'Input ' + (i + 1)} title={layer === 1 ? ed.controls.get(i + 1)?.name : undefined}
          className={(focus === i + 1 ? 'selected ' : '') + (counts?.[i] ? 'tested' : '')}>{i + 1}</button>)}</div>
        <div className="spread"><span><b>{layer === 1 ? ed.controls.get(focus)?.name ?? 'Line ' + focus : 'Input ' + focus}</b>
          {counts && ' · ' + counts[focus - 1] + ' presses'}</span>
          {layer > 0 && <button className="link" onClick={() => ed.go('buttons', focus - 1)}>Edit line {focus}</button>}</div>
      </> : <Notice>Waiting for a full report for this layer. Press a physical button to trigger a change.</Notice>}
    </section>
    <section className="panel">
      <h2>Shift states</h2>
      <div className="row">{['SHIFT1', 'SHIFT2', ...range(7).map(i => 'SubSHIFT ' + (i + 1))].map((s, i) =>
        <span key={s} className={'pill ' + ((i === 0 ? live.shift1 : i === 1 ? live.shift2 : live.subShifts.includes(i - 1)) ? 'ok' : '')}>{s}</span>)}</div>
      <h3>Active Boolean records</h3><p className="dim">{live.booleans ? [...live.booleans].join(' · ') || 'None' : 'Waiting for report 0x0C'}</p>
      {live.switches && <><h3>Modal switches</h3><p className="dim">{live.switches.join(' · ')}</p></>}
    </section>
  </>;
}

function Events({ live, ed }: { live: LiveState; ed: Editor }) {
  const [filter, select] = useState('all');
  const events = live.monitor.recent().filter(e => filter === 'all' || e.type === filter);
  return <section className="panel">
    <div className="spread"><h2>Recent events</h2>
      <select value={filter} aria-label="Filter events" onChange={e => select(e.target.value)}>
        {['all', 'button', 'physical', 'hat', 'virtual', 'logical'].map((s, i) => <option key={s} value={s}>{i ? s : 'All inputs'}</option>)}
      </select></div>
    <div className="table-scroll"><table className="lines"><thead><tr><th>Elapsed</th><th>Layer</th><th>Input</th><th>Action</th></tr></thead>
      <tbody>{events.slice(0, 80).map(e => <tr key={e.n}>
        <td className="num">{((e.time - live.monitor.firstTime) / 1000).toFixed(3)} s</td><td>{e.type}</td>
        <td>{e.control} {e.type === 'physical' && ed.controls.get(e.control)?.name}</td>
        <td>{e.type === 'hat' ? live.monitor.hatLabel(e.control - 1, e.value) : e.value ? 'Press' : 'Release'}</td></tr>)}</tbody></table></div>
    {!events.length && <p className="empty">No events yet. Press a button or move a hat.</p>}
  </section>;
}
