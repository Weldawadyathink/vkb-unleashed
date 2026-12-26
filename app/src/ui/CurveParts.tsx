import { useSyncExternalStore, useEffect, useRef, useState, type ReactNode } from 'react';
import { ClipboardCopy, ClipboardPaste, Download, RotateCcw, Upload } from 'lucide-react';
import { CURVE_PRESETS, curveOutput, curvePoints, fallingIntervals, gainCsv, linkedCurve, parseGains } from '../core/curve';
import { CURVE_POINTS } from '../core/schema';
import { download } from '../session';
import { messageOf, Modal, Notice, Numeric, range } from './shared';

const flat = curvePoints(0);
const path = (pts: number[]) => 'M0,100 ' + range(50).map((i) =>
  'L' + (i + 1) * 2 + ',' + (100 - curveOutput(pts, (i + 1) / 50) * 100)).join(' ');

function Reversals({ points }: { points: number[] }) {
  const intervals = fallingIntervals(points);
  if (!intervals.length) return null;
  return <Notice kind="warn">Estimated output falls as travel increases within {intervals.map(n => n + '–' + (n + 10) + '%').join(', ')}.
    Check that this is intentional.</Notice>;
}

type Display = { points: number[]; shape: number | null; on: boolean };
export function CurvePlot({ now, was, index, shape, drag, caption }: {
  now: Display; was: Display; index: number; shape: (value: number) => void; caption?: ReactNode;
  drag: (point: number, output: number, group: string) => void;
}) {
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
  const preset = CURVE_PRESETS.find(p => p.shape === now.shape);
  const changed = was.on !== now.on || was.points.some((v, i) => v !== now.points[i]);
  function move(e: React.PointerEvent<SVGEllipseElement>, i: number) {
    if (!svg.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const matrix = svg.current.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    const output = Math.max(0, Math.min(1, 1 - point.y / 100));
    drag(i, output, 'gesture/' + gesture.current);
  }
  return <div className="curve">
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
    <Reversals points={now.points}/>
    <p className="dim small">{caption ?? <>Curve {index + 1} · {now.on ? 'Active' : 'Stored, currently off'}. Travel runs left to right. Drag a point up for more output. Editing turns the curve on.</>}</p>
  </div>;
}

export function GainTools({ index, points, block, original, label, save, gain, restore, source, routing, paste }: {
  source: string; routing: string; paste: (points: number[]) => void;
  index: number; points: number[]; block: Uint8Array; original: Uint8Array; label: (travel: number) => string;
  save: (points: number[], group?: string) => void; gain: (i: number, value: number) => void; restore: () => void;
}) {
  const [kind, link] = useState(0), [first, left] = useState(25), [second, right] = useState(60);
  const [error, fail] = useState('');
  const version = useRef(0);
  // A delayed read must not replace a newer edit or land on another axis.
  useEffect(() => () => { version.current++; }, [block, index]);
  const linked = (a: number, b: number) =>
    save(linkedCurve(a, kind === 2 ? b : undefined), 'bezier/' + index);
  return <section className="panel">
    <h3>Gain at each point</h3>
    <p className="dim">128 gives a linear response. Each value below shows the resulting output percentage.</p>
    <div className="gain-values">
      {points.map((v, i) => <label key={i} className={original[i] !== v ? 'changed' : ''}>{(i + 1) * 10}%
        <Numeric label={label((i + 1) * 10)} value={v} set={k => gain(i, k)}/>
        <small>{(curveOutput(points, (i + 1) / 10) * 100).toFixed(1)}%</small>
      </label>)}
    </div>
    <div className="row">
      <button className="btn" onClick={() => save(flat)}>Flatten</button>
      <button className="btn" onClick={restore}>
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
        const request = ++version.current;
        fail('');
        try {
          if (f.size > 1024) throw new Error('Choose a curve CSV under 1 KB.');
          const parsed = parseGains(await f.text());
          if (version.current !== request) return;
          save(parsed);
        } catch (err) { if (version.current === request) fail(messageOf(err)); }
      }}/></label>
    </div>
    <CurveClipboard name={source + ' · Curve ' + (index + 1)} routing={routing} points={points} paste={values => {
      version.current++; fail(''); paste(values);
    }}/>
    {error && <Notice kind="warn">{error}</Notice>}
  </section>;
}

// A gain snapshot can cross profile generations. No controller identity,
// calibration, assignments, enable flags or 99% mode are copied with it.
type CurveCopy = { name: string; points: number[] };
let copied: CurveCopy | undefined;
const listeners = new Set<() => void>();
const subscribe = (callback: () => void) => {
  listeners.add(callback);
  return () => { listeners.delete(callback); };
};
const latest = () => copied;
function update(copy?: CurveCopy) {
  copied = copy;
  for (const callback of listeners) callback();
}

function CurveClipboard({ name, points, routing, paste }: {
  name: string; points: number[]; routing: string; paste: (values: number[]) => void;
}) {
  const clip = useSyncExternalStore(subscribe, latest);
  const [review, show] = useState(false);
  const changed = clip && points.filter((v, i) => v !== clip.points[i]).length;
  return <>
    <div className="row">
      <button className="btn" onClick={() => {
        update({ name, points: points.slice() });
      }}><ClipboardCopy/>Copy response gains</button>
      {clip && <button className="btn" onClick={() => show(true)}><ClipboardPaste/>Compare and paste</button>}
    </div>
    {clip && <p role="status" className="dim">Copied in this window · {clip.name} <button className="link"
      onClick={() => update()}>Clear copy</button></p>}
    {review && clip && <Modal title="Compare response gains" wide onClose={() => show(false)}>
      <p><b>From</b> · {clip.name}</p>
      <p><b>To</b> · {name}</p>
      <Notice>{routing}. Any control using this destination slot shares the new gains.</Notice>
      <div className="curve-comparison">
        <div className="curve">
          <svg viewBox="-4 -4 108 108" preserveAspectRatio="none" role="img" aria-label="Stored response before and after paste">
            <rect className="frame" width="100" height="100"/>
            <path className="grid" d="M0,50 H100 M50,0 V100"/>
            <path className="was" strokeDasharray="6 4" d={path(points)}/>
            <path className="now" d={path(clip.points)}/>
          </svg>
          <p className="dim">Estimated output by travel. Dashed shows the current gains. Solid shows the copy.</p>
        </div>
        <table aria-label="Response gains by travel">
          <thead><tr><th>Travel</th><th>Current</th><th>Copied</th></tr></thead>
          <tbody>{points.map((v, i) => <tr key={i}><th scope="row">{(i + 1) * 10}%</th><td>{v}</td>
            <td>{v === clip.points[i] ? v : <strong>{clip.points[i]}</strong>}</td></tr>)}</tbody>
        </table>
      </div>
      <Reversals points={clip.points}/>
      <p>{changed ? changed + ' of 10 gains will change. The curve’s enable state, mode, assignments and calibration stay as they are.' :
        'The stored gains already match.'}</p>
      <div className="actions">
        <button className="btn" onClick={() => show(false)}>Cancel</button>
        <button className="btn primary" disabled={!changed} onClick={() => {
          show(false); paste(clip.points.slice());
        }}>Paste gains into draft</button>
      </div>
    </Modal>}
  </>;
}
