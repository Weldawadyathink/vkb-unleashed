import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download, RotateCcw, Upload } from 'lucide-react';
import type { Editor } from '../App';
import {
  copyCurve, CURVE_PRESETS, curveChoice, curveMode, curveOutput, curvePoints, curveState, curveUsers, gainCsv,
  linkedCurve, parseGains, setCurveOn, setCurvePoint, setCurveShape, setGain, setGains,
} from '../core/curve';
import { CLASSIC_SIZE } from '../core/block';
import { CURVE_COUNT, CURVE_POINTS, curveBase } from '../core/schema';
import { download } from '../session';
import { SettingRow } from './Settings';
import { messageOf, Notice, Numeric, range, Toggle } from './shared';

const flat = curvePoints(0);
const path = (pts: number[]) => 'M0,100 ' + range(50).map((i) =>
  'L' + (i + 1) * 2 + ',' + (100 - curveOutput(pts, (i + 1) / 50) * 100)).join(' ');

export const CurveEditor = memo(function CurveEditor({ ed, n, full = false }: { ed: Editor; n: number; full?: boolean }) {
  const now = useMemo(() => curveState(ed.block, n), [ed.block, n]);
  const was = useMemo(() => curveState(ed.original, n), [ed.original, n]);
  const index = now.index;
  const others = index === null ? [] : curveUsers(ed.block, index).filter(i => i !== n);
  const svg = useRef<SVGSVGElement>(null);
  const gesture = useRef(0);
  const [radii, resize] = useState([2.5, 2.5]);
  useEffect(() => {
    if (!svg.current) return;
    const observer = new ResizeObserver(([{ contentRect: r }]) => {
      if (r.width && r.height) resize([756 / r.width, 756 / r.height]);
    });
    observer.observe(svg.current);
    return () => observer.disconnect();
  }, [index]);
  const [copy, choose] = useState(-1);
  const preset = CURVE_PRESETS.find(p => p.shape === now.shape);
  const changed = was.on !== now.on || was.points.some((v, i) => v !== now.points[i]);
  const mode = <div className="setting-fields">
    {full && ed.block.length !== CLASSIC_SIZE && <SettingRow ed={ed} def={curveChoice(n)}/>}
    <Toggle label="Apply response curve" checked={now.on} disabled={index === null && !now.on}
      set={v => ed.edit(b => setCurveOn(b, n, v))}/>
  </div>;
  if (index === null) return <div>{mode}<Notice>Assign one of the eight stored curves in Axes to edit this sensor.</Notice></div>;

  function move(e: React.PointerEvent<SVGEllipseElement>, i: number) {
    if (!svg.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current.getScreenCTM()!.inverse());
    const output = Math.max(0, Math.min(1, 1 - point.y / 100));
    ed.edit(b => setCurvePoint(b, n, i, output), 'verified', 'gesture/' + gesture.current);
  }
  const shape = (v: number) => ed.edit(b => setCurveShape(b, n, v), 'verified', 'shape/' + n);
  const disabledCopy = copy === index || copy < 0 || !!curveUsers(ed.block, copy).length;
  return <>
    {mode}
    {!!others.length && <Notice kind="warn">Curve {index + 1} is active on sensor{others.length > 1 ? 's' : ''} {others.map(v => v + 1).join(', ')} too.
      Changes to its gains apply to all of them.</Notice>}
    <div className="curve">
      <label className="ifield"><span>Response</span>
        <select aria-label="Response preset" value={preset ? preset.shape : now.shape === null ? 'custom' : now.shape}
          onChange={e => e.target.value !== 'custom' && shape(+e.target.value)}>
          {CURVE_PRESETS.map(p => <option key={p.shape} value={p.shape}>{p.name}</option>)}
          {!preset && now.shape !== null && <option value={now.shape}>{now.shape > 0 ? 'Soft' : 'Sharp'} center, {Math.abs(now.shape)}%</option>}
          {now.shape === null && <option value="custom">Custom</option>}
        </select></label>
      <label className="ifield"><span>Sharper – softer</span>
        <input type="range" min={-100} max={100} step={5} value={now.shape ?? 0} onChange={e => shape(+e.target.value)}/></label>
      <svg ref={svg} viewBox="-4 -4 108 108" preserveAspectRatio="none" aria-label={'Curve ' + (index + 1) + ' response graph'}>
        <rect className="frame" width="100" height="100"/>
        <path className="grid" d="M0,50 H100 M50,0 V100"/>
        <path className="straight" d="M0,100 L100,0"/>
        {changed && <path className="was" d={path(was.on && was.points.length ? was.points : flat)}/>}
        <path className="now" d={path(now.points)} opacity={now.on ? 1 : 0.56}/>
        {now.points.map((v, i) => {
          const x = (i + 1) / CURVE_POINTS;
          return <ellipse key={i} className="dot" cx={x * 100} cy={100 - curveOutput(now.points, x) * 100} rx={radii[0]} ry={radii[1]}
            onPointerDown={e => { gesture.current = e.timeStamp; e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); }}
            onPointerMove={e => move(e, i)}
            onPointerUp={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}>
            <title>{x * 100}% travel · gain {v}</title>
          </ellipse>;
        })}
      </svg>
      <p className="dim small">Curve {index + 1} · {now.on ? 'Active' : 'Stored, currently off'}. Travel runs left to right. Drag a point up for more output. Editing turns the curve on.</p>
    </div>
    {full && <SettingRow ed={ed} def={curveMode(index)}/>}
    {full && ed.block.length !== CLASSIC_SIZE && <>
      <div className="row">
        <select value={copy} onChange={e => choose(+e.target.value)} aria-label="Copy destination">
          <option value={-1}>Copy to…</option>
          {range(CURVE_COUNT).map(i => {
            const active = !!curveUsers(ed.block, i).length;
            return <option key={i} disabled={i === index || active} value={i}>Curve {i + 1}{active ? ' · active' : ''}</option>;
          })}
        </select>
        <button className="btn" disabled={disabledCopy} onClick={() =>
          ed.edit(b => copyCurve(b, n, copy), 'static', undefined, () => choose(-1))}><Copy/>Copy and assign</button>
      </div>
      {copy >= 0 && !disabledCopy && <small>Replaces the saved points in curve {copy + 1}.</small>}
    </>}
  </>;
});

export const CurveTools = memo(function CurveTools({ ed, n }: { ed: Editor; n: number }) {
  const [kind, link] = useState(0), [first, left] = useState(25), [second, right] = useState(60);
  const [error, fail] = useState('');
  const { index, points } = curveState(ed.block, n);
  if (index === null) return null;
  const source = curveBase(index);
  const save = (p: number[]) => ed.edit(b => setGains(b, n, p));
  const linked = (a: number, b: number) =>
    ed.edit(d => setGains(d, n, linkedCurve(a, kind === 2 ? b : undefined)), 'verified', 'bezier/' + n);
  return <section className="panel">
    <h3>Gain at each point</h3>
    <p className="dim">128 gives a linear response. Each value below shows the resulting output percentage.</p>
    <div className="gain-values">
      {points.map((v, i) => <label key={i} className={ed.original[source + i] !== v ? 'changed' : ''}>{(i + 1) * 10}%
        <Numeric label={'Gain at ' + (i + 1) * 10 + '%'} value={v} set={k => ed.edit(b => setGain(b, n, i, k), 'verified', 'curve/' + n + '/' + i)}/>
        <small>{(curveOutput(points, (i + 1) / 10) * 100).toFixed(1)}%</small>
      </label>)}
    </div>
    <div className="row">
      <button className="btn" onClick={() => save(flat)}>Flatten</button>
      <button className="btn" onClick={() => ed.edit(b => b.set(ed.original.subarray(source, source + CURVE_POINTS), source))}>
        <RotateCcw/>Restore gains</button>
    </div>
    <label className="field"><span>Linked points</span>
      <select aria-label="Linked points" value={kind} onChange={e => link(+e.target.value)}>
        <option value={0}>Independent</option><option value={1}>Quadratic</option><option value={2}>Cubic Bézier</option>
      </select>
    </label>
    {kind > 0 && <>
      <label className="field"><span>First handle · {first}%</span>
        <input type="range" min={0} max={100} value={first} onChange={e => { left(+e.target.value); linked(+e.target.value, second); }}/></label>
      {kind === 2 && <label className="field"><span>Second handle · {second}%</span>
        <input type="range" min={0} max={100} value={second} onChange={e => { right(+e.target.value); linked(first, +e.target.value); }}/></label>}
      <button className="btn" onClick={() => linked(first, second)}>Apply handles</button>
    </>}
    <div className="binary-summary">
      <button className="btn" onClick={() => download('curve-' + (index + 1) + '.csv', new TextEncoder().encode(gainCsv(points)), 'text/csv')}>
        <Download/>Export curve</button>
      <label className="btn import-data"><Upload/>Import CSV<input type="file" aria-label="Import curve CSV" accept=".csv" onChange={async e => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (!f) return;
        fail('');
        try {
          if (f.size > 1024) throw new Error('Choose a curve CSV under 1 KB.');
          save(parseGains(await f.text()));
        } catch (err) { fail(messageOf(err)); }
      }}/></label>
    </div>
    {error && <Notice kind="warn">{error}</Notice>}
  </section>;
});
