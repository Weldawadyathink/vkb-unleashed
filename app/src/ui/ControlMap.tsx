import { lazy, memo, Suspense, useMemo, useState } from 'react';
import { Activity, ArrowRight, Cable, ChevronRight, SlidersHorizontal } from 'lucide-react';
import type { Editor } from '../App';
import type { Session } from '../session';
import type { Layer } from '../core/chart';
import { mapGroups, type MapGroup } from '../core/controlMap';
import { hardwarePanels } from '../core/panels';
import { axisCount } from '../core/block';
import { axisInfo, type LiveState } from '../core/input';
import { inputType } from '../core/schema';
import { matchesGrip, scgModule } from '../core/scg';
import { stecsLayout } from '../core/stecs';
import { inspectModule } from '../maintenance';
import type { DeviceActions } from './operations';
import { DemoPad } from './DemoPad';
import { SwitchAxes } from './SwitchAxes';
import { hexId, Notice, range, Toggle } from './shared';
import './control-map.css';

const PanelMap = lazy(() => import('./PanelMap').then(m => ({ default: m.PanelMap })));

interface Props {
  ed: Editor;
  session: Session;
  actions: DeviceActions;
  live: LiveState | null;
  diagram?: () => void;
}

function ScgInfo({ session, actions }: Pick<Props, 'session' | 'actions'>) {
  if (!session.transport) return null;
  return range(8).map(i => {
    const grip = scgModule(session.original, i);
    if (!grip) return null;
    const detected = session.layout?.scg?.[i];
    const info = matchesGrip(grip, detected) ? detected : undefined;
    return <div className="grip-info" key={i}>
      <div className="row">
        <button className="btn" onClick={() => actions.run(() => inspectModule(session, i), () => {})}>
          <Cable/>{info ? 'Refresh' : 'Read'} {grip.name} grip</button>
        {info ? <>
          <small>Version 0x{hexId(info.version)}</small>
          {info.entries.map(entry => <span className="pill ok" key={entry.name}>{entry.name} · {entry.value}</span>)}
        </> : <small>Module {i + 1} · {grip.family === 'SCG-M' ? 'Identify the A1 and C1 controls.' : 'Read the five insert IDs.'}</small>}
      </div>
    </div>;
  });
}

export function GripInfo({ session, actions }: Pick<Props, 'session' | 'actions'>) {
  if (stecsLayout(session.productId)?.handle !== 'standard' || !session.transport) return null;
  const grip = session.layout?.inserts;
  const problem = grip?.modules.some(m => !m.ok);
  return <div className="grip-info">
    <div className="row">
      <button className="btn" onClick={() => actions.run(() => inspectModule(session, 1), () => {})}>
        <Cable/>{grip ? 'Refresh grip modules' : 'Read grip modules'}</button>
      {grip ? grip.modules.map(m => <span key={m.name} className={'pill ' + (m.ok ? 'ok' : 'unsure')}>{m.name} · {
        !m.ok ? m.detected + ' / ' + m.configured : m.detected === 7 ? 'Stick' : m.detected === 1 ? 'Push' : m.detected + '-way'
      }</span>) : <span className="dim small">Identify replaceable hats and switches on the STECS handle.</span>}
    </div>
    {problem && <Notice kind="warn">Some inserts have an unknown type or disagree with the configuration. Numbers show the detected and configured types. Affected directions are left unnamed.</Notice>}
  </div>;
}

export function ControlMap({ ed, session, live, actions, diagram }: Props) {
  const [query, search] = useState('');
  const [all, showAll] = useState(false);
  const [picture, illustrate] = useState(false);
  const panels = useMemo(() => hardwarePanels(ed.block, ed.controls, session.layout), [ed.block, ed.controls, session.layout]);
  const [follow, choose] = useState<'auto' | '0' | '1' | '2'>('auto');
  const layer = follow === 'auto' ? live?.shift1 ? 1 : live?.shift2 ? 2 : 0 : +follow as Layer;
  const groups = useMemo(() => mapGroups(ed.block, ed.original, ed.controls, layer), [ed.block, ed.original, ed.controls, layer]);
  const term = query.trim().toLowerCase();
  const shown = useMemo(() => groups.map(g => ({ ...g, lines: g.lines.filter(r =>
    (all || r.active) && r.search.includes(term)) })).filter(g => g.lines.length), [groups, all, term]);
  const axes = useMemo(() => range(axisCount(ed.block)).map(i => ({ i, ...axisInfo(ed.block, i) })).filter(a => a.enabled), [ed.block]);
  const last = live?.monitor.lastPress?.control;
  const vertical = session.layout?.verticalSEM;
  return <div className="map-view">
    <div className="spread map-heading">
      <div><h2>{session.name}</h2>
        <p className="dim">Select an axis or contact to edit its assignment. Names follow local edits, USB labels and detected modules.</p></div>
      <div className="row">
        {!!panels.length && <button className={'btn' + (picture ? ' primary' : '')} aria-pressed={picture}
          onClick={() => illustrate(!picture)}>Panel diagram</button>}
        <button className="btn" onClick={() => ed.rename(last ?? 1)}>Control names</button>
        {diagram && <button className="btn" onClick={diagram}>Stick diagram</button>}
        {session.transport && <button className="btn" onClick={() => ed.go('live')}><Activity/>Input monitor</button>}
        <button className="btn" onClick={() => ed.go('device', 6)}>Overview<ArrowRight/></button>
      </div>
    </div>
    <DemoPad session={session}/>
    <ScgInfo session={session} actions={actions}/>
    <GripInfo session={session} actions={actions}/>
    {!!axes.length && <section className="map-axes" aria-label="Configured axes">
      {axes.map(a => {
        const value = live?.axes[a.i];
        const pct = value === undefined ? undefined : Math.min(100, value * 100 / axisInfo(ed.original, a.i).max);
        return <button key={a.i} aria-label={'Edit axis ' + (a.i + 1) + ' ' + a.name} onClick={() => ed.go('axes', a.i)}>
          <div><b><span>{a.i + 1}</span>{a.name}</b><code>{pct !== undefined ? pct.toFixed(1) + '%' : a.visible ? 'Axis' : 'Hidden'}</code></div>
          <div className="map-track"><i style={{ transform: 'scaleX(' + ((pct ?? 0) / 100) + ')' }}/></div>
          <small>{!a.visible && 'Hidden · '}Sensor {a.sensor + 1} · {inputType(ed.block, a.sensor)}</small>
        </button>;
      })}
    </section>}
    <div className="map-bar spread">
      <div className="row">
        <input type="search" placeholder="Find a control or output" value={query} aria-label="Search control map" onChange={e => search(e.target.value)}/>
        <select aria-label="Map layer" value={follow} onChange={e => choose(e.target.value as typeof follow)}>
          <option value="auto">{live ? 'Live · ' + (layer ? 'Shift ' + layer : 'Normal') : 'Automatic'}</option>
          <option value="0">Normal</option><option value="1">Shift 1</option><option value="2">Shift 2</option>
        </select>
        <Toggle label="All 128 lines" checked={all} set={showAll}/>
      </div>
      {last ? <button className="btn primary" onClick={() => ed.go('buttons', last - 1)}>Edit last press · {last}<ChevronRight/></button> :
        <button className="btn" onClick={() => ed.go('buttons')}><SlidersHorizontal/>Button editor</button>}
    </div>
    {picture && !!panels.length && <Suspense fallback={<p role="status">Loading layout…</p>}>
      <PanelMap panels={panels} groups={groups} ed={ed} held={live ? [...live.lines].join(',') : ''}/>
    </Suspense>}
    {shown.map(g => <LineGroup group={g} key={g.id} ed={ed} held={g.lines.filter(r => live?.lines.has(r.line)).map(r => r.line).join(',')}
      vertical={g.slot !== undefined && !!vertical?.includes(g.slot)}/>)}
    {!shown.length && <div className="panel empty">
      <p>{term ? 'No controls match your search.' : 'This profile has no named or assigned button contacts.'}</p>
      <button className="link" onClick={() => { search(''); showAll(true); }}>Show every line</button>
    </div>}
    <p className="dim small">The map shows draft routes. Live values come from the configuration on the controller. Confirm control names by pressing them, especially after moving or replacing a module.</p>
  </div>;
}

// Ignore high-rate axis samples when no button in this group has changed.
const LineGroup = memo(function LineGroup({ group, ed, held, vertical }: {
  group: MapGroup; ed: Editor; held: string; vertical: boolean;
}) {
  const pressed = new Set(held.split(',').map(Number));
  return <section className="map-group" aria-label={group.name}>
    <div className="spread"><h3>{group.name} {group.slot !== undefined && <small>Slot {group.slot + 1}</small>}</h3>
      {group.slot !== undefined && <div className="row">
        {group.sem && <Toggle label="Reverse landing gear labels" checked={vertical} set={v => ed.orientSEM(group.slot!, v)}/>}
        <SwitchAxes ed={ed} index={group.slot}/>
      </div>}</div>
    <div>{group.lines.map(r => <button key={r.line} aria-label={'Edit line ' + r.line + ' ' + r.name + ' · ' + r.output}
      onClick={() => ed.go('buttons', r.line - 1)} className={(pressed.has(r.line) ? 'is-held' : '') + (r.changed ? ' is-changed' : '')}>
      <span>{r.line}</span><div><b>{r.name}</b><small>{r.output}</small></div><ChevronRight size={15}/>
    </button>)}</div>
  </section>;
});
