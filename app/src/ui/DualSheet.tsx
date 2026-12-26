import { memo, useMemo, useRef, useState } from 'react';
import { ArrowLeft, FileDown, ImageDown, Printer } from 'lucide-react';
import { ACTION_LIMIT, actionLabel, bindingRows, editBinding, layerAction, LAYERS, needsReview,
  type BindingRow, type Route, type Sheet } from '../core/bindings';
import { chartFits, gladiatorChart, type GroupDef } from '../core/chart';
import { stickModel } from '../core/identity';
import { deviceReport } from '../core/report';
import { download } from '../session';
import { diagramColours, diagramPng, short } from './BindingDiagram';
import { compactLayout, markerName } from './CompactStick';
import { Brand } from './Home';
import { messageOf, Modal, Notice } from './shared';
import { StickArt } from './StickArt';
import type { OpenWorkspace } from './WorkspaceList';
import './dual-sheet.css';

const width = 1552, height = 1066, panel = 746;
const columns = [['trigger', 'rapid', 'a2', 'b1', 'd1', 'a1', 'c1'], ['a3', 'a4', 'f', 'sw1', 'en']];
const sides = ['Left', 'Right'];
function describe(entry: OpenWorkspace) {
  const { hand, mount, diagram, sheet } = entry.gladiator!;
  const { block, controls, apply, dirty } = diagram();
  const { name, original, layout, productId } = entry.session;
  if (!chartFits(controls) || stickModel(block, productId).hand !== hand) return;
  const chart = gladiatorChart(original, layout?.gladiator);
  const rows = bindingRows(deviceReport(name, block, original, controls));
  return {
    hand, mount: mount ?? 'standard', chart, apply, dirty, sheet: sheet(),
    axes: rows.filter(r => r.kind === 'Axis'),
    lines: new Map(rows.filter(r => r.kind === 'Line').map(r => [controls.get(r.number)?.key, r])),
    controls,
  };
}

type Side = NonNullable<ReturnType<typeof describe>>;
type Target = { index: number; row: BindingRow; route: Route };

export default function DualSheet({ entries, close, open }: {
  entries: OpenWorkspace[]; close: () => void; open: (entry: OpenWorkspace) => void;
}) {
  const [stick, set] = useState(() => entries.map(describe));
  const [layers, show] = useState([0, 0]);
  const [target, choose] = useState<Target>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  const drawing = useRef<SVGSVGElement>(null);
  const pdf = window.unleashed?.reportPdf;
  const ready = stick.every(Boolean);
  const editedProfiles = entries.some(e => e.profileChanged);
  async function generate(kind: 'pdf' | 'png') {
    if (busy || !drawing.current) return;
    warn(''); wait(true);
    try {
      const name = 'dual-gladiators-L' + layers[0] + '-R' + layers[1];
      await document.fonts.ready;
      if (kind === 'png') download(name + '.png', await diagramPng(drawing.current), 'image/png');
      else if (pdf) {
        const data = await pdf();
        if (!data?.length) throw new Error('The PDF could not be created.');
        download(name + '.pdf', data, 'application/pdf');
      } else window.print();
    } catch (e) { warn(messageOf(e)); }
    finally { wait(false); }
  }
  function commit(next: Sheet) {
    if (!target || busy) return;
    const { index } = target;
    const side = stick[index]!;
    side.apply(next);
    set(stick.map((s, i) => i === index ? { ...side, sheet: next, dirty: true } : s));
    choose(undefined);
  }
  return <main className="dual-sticks pair-sheet">
    <div className="pair-head">
      <div className="spread">
        <Brand/>
        <button className="btn" disabled={busy} onClick={close}><ArrowLeft/>Dual Gladiators</button>
      </div>
      <header className="spread">
        <h1>Both binding sheets</h1>
        {ready && <div className="row">
          <button className="btn" disabled={busy} onClick={() => generate('png')}><ImageDown/>Save PNG</button>
          <button className="btn primary" disabled={busy} onClick={() => generate('pdf')}>
            {pdf ? <><FileDown/>Save PDF</> : <><Printer/>Print / PDF</>}
          </button>
        </div>}
      </header>
      <div className="dual-grid">
        {entries.map((entry, i) => <div className="row" key={entry.id}>
          <button className="btn" disabled={busy} onClick={() => open(entry)}>Open {sides[i].toLowerCase()} sheet</button>
          {ready && <select aria-label={sides[i] + ' layer'} disabled={busy} value={layers[i]}
            onChange={e => show(layers.map((n, j) => i === j ? Number(e.target.value) : n))}>
            {LAYERS.map((label, n) => <option value={n} key={label}>{label}</option>)}
          </select>}
          {stick[i]?.dirty && <span className="pill warn">Unsaved sheet</span>}
        </div>)}
      </div>
      {error && <Notice kind="warn">{error}</Notice>}
      {ready ? <p className="dim">Choose any assignment to edit the game note for that hand and layer. Save or undo in the individual sheet. The picture uses each editor’s current profile and shortens long text.</p>
        : <Notice kind="warn">A draft no longer matches its original grip. Review that workspace before combining the diagrams.</Notice>}
      {ready && editedProfiles && <Notice kind="warn">The picture includes profile changes that have not been applied to the controller.</Notice>}
    </div>
    {ready && <div className="pair-paper" aria-busy={busy} tabIndex={0} aria-label="Both sticks · scroll for other hand">
      <svg className="binding-picture" ref={drawing} viewBox={'0 0 ' + width + ' ' + height}
        role="group" aria-label="Dual Gladiator assignments" xmlns="http://www.w3.org/2000/svg">
        <style>{diagramColours}</style>
        <rect width={width} height={height} fill="white"/>
        <path d="M776 18V1012" stroke="#bccdd5" strokeWidth={1.5}/>
        {stick.map((side, i) => <Hand key={i} side={side!} index={i} layer={layers[i]} busy={busy} choose={choose}/>)}
        <path d="M18 1018H1534" stroke="#a3b6c0"/>
        <text x={18} y={1048} fontSize={17} fill="#284859" fontWeight="bold">VKB Unleashed   /   Dual Gladiators{editedProfiles && '   ·   Draft'}</text>
        <text x={width - 18} y={1048} textAnchor="end" fontSize={16} fill="#415c6b">A = axis   ·   B = button   ·   Contact numbers at left   ·   ! = check assignment   ·   … = shortened</text>
      </svg>
    </div>}
    {target && <Note target={target} sheet={stick[target.index]!.sheet} close={() => choose(undefined)} commit={commit}/>}
  </main>;
}

const Hand = memo(function Hand({ side, index, layer, busy, choose }: {
  side: Side; index: number; layer: number; busy: boolean; choose: (target: Target) => void;
}) {
  const { hand, mount, chart, sheet, controls } = side;
  const { groups, axes, second } = chart;
  const { x, y, scale, markers } = useMemo(() => compactLayout(hand, mount, groups), [hand, mount, groups]);
  const accent = index ? '#344c77' : '#0e615b';
  function line(row: BindingRow, caption: string, x: number, y: number, w: number) {
    const route = row.routes[layer] ?? row.routes[0];
    const { action, review } = layerAction(sheet, row, layer);
    const label = row.kind === 'Line' && controls.get(row.number)?.custom ? row.control :
      caption.replace('first stage', 'Stage 1').replace('second stage', 'Stage 2').replace('the other way', 'other way');
    const value = action || route.output;
    const button = action && /^Button (\d+)$/.exec(route.output)?.[1];
    const num = (row.kind === 'Axis' ? 'A' : '') + row.number;
    const pick = () => { if (!busy) choose({ index, row, route }); };
    const title = [sides[index], row.kind, row.number, row.control, route.output, action, review && 'Check mapping'].filter(Boolean).join(' · ');
    return <g key={route.key} className="pair-action" role="button" tabIndex={busy ? -1 : 0} aria-disabled={busy} aria-label={title} onClick={pick}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }}>
      <title>{title}</title>
      <rect x={x} y={y} width={w} height={23} fill={review ? '#fff0d9' : '#eef3f5'}/>
      <text x={x + 6} y={y + 17} fontSize={14} fill="#49606d">{num}</text>
      <text x={x + 36} y={y + 17} fontSize={15} fill="#344d5b">{short(label, 94, 15)}</text>
      <text x={x + 137} y={y + 17} fontSize={16} fontWeight={action ? 'bold' : 'normal'}
        fill={review ? '#994105' : action ? '#005849' : '#466275'}>{short((review ? '! ' : '') + value, w - (button ? 192 : 144), 16)}</text>
      {button && <text x={x + w - 6} y={y + 17} fontSize={14} fill="#49606d" textAnchor="end">B{button}</text>}
    </g>;
  }
  const label = (name: string, x: number, y: number, w: number) => <g>
    <rect x={x} y={y} width={w} height={24} fill={accent} rx={3}/>
    <text x={x + 8} y={y + 17} fontSize={16} fill="white" fontWeight="bold">{name}</text>
  </g>;
  function group(g: GroupDef, x: number, y: number) {
    return <g key={g.id}>
      {label(g.title, x, y, 368)}
      {g.rows.map((r, i) => line(side.lines.get(r.key)!, r.label, x, y + 25 + i * 24, 368))}
    </g>;
  }
  const notes = sheet.notes.split('\n').filter(s => s.trim());
  const axisX = index ? 0 : panel - 380;
  const hint = mount === 'omni' ? ' · Omni' : '';
  return <g transform={'translate(' + (index ? 788 : 18) + ' 0)'}>
    <text x={0} y={44} fontSize={27} fontWeight="bold" fill="#162f40">{short(sheet.title || sides[index] + ' Gladiator', 466, 27)}</text>
    <text x={panel} y={43} textAnchor="end" fontSize={19} fontWeight="bold" fill={accent}>{sides[index]} SCG{hint} · {LAYERS[layer]}</text>
    <g transform={'translate(' + (index ? 390 : 0) + ' 56) scale(.89)'}>
      <g transform={'translate(' + x + ' ' + y + ') scale(' + scale + ')'}><StickArt hand={hand} mount={mount}/></g>
      {markers.map(m => <g key={m.group.id}>
        <line x1={m.left ? 46 : 354} x2={m.x} y1={m.at} y2={m.y} stroke="#628293" strokeWidth={1.3}/>
        <circle cx={m.x} cy={m.y} r={5} fill={accent} stroke="white" strokeWidth={1.5}/>
        <rect x={m.left ? 0 : 348} y={m.at - 15} width={52} height={30} rx={6} fill="#e0e9ef"/>
        <text x={m.left ? 26 : 374} y={m.at + 6} textAnchor="middle" fill="#1d4052" fontSize={16} fontWeight="bold">{markerName(m.group.id, second)}</text>
      </g>)}
    </g>
    {label('Axes', axisX, 76, 380)}
    {axes.map((a, i) => line(side.axes[a.slot], a.label, axisX, 101 + i * 24, 380))}
    {notes.length > 0 && <g>
      <text x={axisX + 6} y={276} fontSize={15} fontWeight="bold" fill={accent}>NOTES</text>
      {notes.slice(0, 4).map((note, i) => <text key={i} x={axisX + 6} y={300 + i * 21} fontSize={16}
        fill="#415c6b">{short(note + (i === 3 && notes.length > 4 ? '…' : ''), 366, 16)}</text>)}
    </g>}
    {columns.map((ids, col) => {
      let at = 395;
      return ids.map(id => {
        const g = groups.find(item => item.id === id);
        if (!g) return null;
        const section = group(g, col * 378, at);
        at += 29 + 24 * g.rows.length;
        return section;
      });
    })}
  </g>;
});

function Note({ target, sheet, close, commit }: {
  target: Target; sheet: Sheet; close: () => void; commit: (sheet: Sheet) => void;
}) {
  const { row, route, index } = target;
  const [value, change] = useState(sheet.actions[route.key]?.action ?? '');
  const [error, warn] = useState('');
  const review = needsReview(sheet, route);
  const fallsBack = !!route.layer && row.routes[0].output === route.output;
  function submit() {
    try {
      const action = value.trim() && actionLabel(value);
      const next = editBinding(sheet, route, action, true);
      if (action === (sheet.actions[route.key]?.action ?? '') && !review) close();
      else commit(next);
    } catch (e) { warn(messageOf(e)); }
  }
  return <Modal title={sides[index] + ' game action'} onClose={close}>
    <form onSubmit={e => { e.preventDefault(); submit(); }}>
      <p>{row.kind} {row.number} · {row.control} · {route.output} · {LAYERS[route.layer]}</p>
      {review && <Notice kind="warn">Previously {sheet.actions[route.key].control} · {sheet.actions[route.key].output}. Saving confirms the current assignment.</Notice>}
      <label>Game action<input className="pair-edit" autoFocus value={value} maxLength={ACTION_LIMIT} onChange={e => change(e.target.value)}/></label>
      {fallsBack && <p className="dim">Leave blank to use the Normal action for this output.</p>}
      {error && <Notice kind="warn">{error}</Notice>}
      <div className="actions">
        <button className="btn" type="button" onClick={close}>Cancel</button>
        <button className="btn primary" type="submit">{review ? 'Confirm assignment' : 'Apply note'}</button>
      </div>
    </form>
  </Modal>;
}
