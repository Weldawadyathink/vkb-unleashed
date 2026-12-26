import { useMemo, useState } from 'react';
import { Copy } from 'lucide-react';
import type { Editor } from '../App';
import { curvePoints, outputGain } from '../core/curve';
import { ngCurve } from '../core/v20';
import type { NgTable } from '../core/v20Buttons';
import { copyNgCurve, describeNgCurve, inUse, ngCurveState, ngCurveUses, setNgGain, setNgGains } from '../core/v20Curves';
import { CurvePlot, GainTools } from './CurveParts';
import { Notice, NumberField } from './shared';

export function V20Curves({ ed, index, choose, axis, line }: {
  ed: Pick<Editor, 'block' | 'original' | 'edit' | 'workspace'>; index: number; choose: (n: number) => void;
  axis: (n: number) => void; line: (table: NgTable, n: number) => void;
}) {
  const [copy, target] = useState(-1);
  const uses = useMemo(() => ngCurveUses(ed.block), [ed.block]);
  const now = ngCurveState(ed.block, index), was = ngCurveState(ed.original, index);
  const { assigned, switches } = uses[index];
  const enabled = assigned.filter(a => a.enabled);
  const at = ngCurve(index);
  const canCopy = copy >= 0 && index !== copy && !inUse(uses[copy]);
  const save = (points: number[], group?: string) => ed.edit(b => setNgGains(b, index, points), 'static', group);
  return <div className="cols axis-edit">
    <section className="panel">
      <h2>Response curve</h2>
      <NumberField label="Curve" min={1} max={8} value={index + 1} set={n => { target(-1); choose(n - 1); }}/>
      <CurvePlot now={now} was={was} index={index}
        shape={v => save(curvePoints(v), 'ng-shape/' + index)}
        drag={(i, output, group) => ed.edit(b => setNgGain(b, index, i, outputGain(i, output)), 'static', group)}
        caption="Estimated response. Drag a point up for more output. Editing gains leaves assignments and enable switches alone."/>
      <h3>Curve {index + 1} assignments</h3>
      {enabled.length + switches.length > 1 && <Notice>Changing these gains can affect multiple controls.</Notice>}
      {!inUse(uses[index]) && <p className="dim">No enabled input or known switch uses this curve.</p>}
      {!!enabled.length && assigned.length > 6 && <div className="row">{enabled.map(a => <button key={a.axis}
        className="link" onClick={() => axis(a.axis)}>Edit virtual axis {a.axis}</button>)}</div>}
      {!!assigned.length && <details open={assigned.length <= 6}>
        <summary>{assigned.length} assigned virtual {assigned.length === 1 ? 'axis' : 'axes'} · {enabled.length} enabled</summary>
        <div className="row">{assigned.map(a => <button key={a.axis} className="btn compact" onClick={() => axis(a.axis)}>
          Axis {a.axis} · {a.enabled ? 'On' : 'Off'}{a.outputs.length ? ' → ' + a.outputs.join(', ') : ''}</button>)}</div>
        <small>Arrows indicate enabled logical outputs. Buttons can switch a curve even if it is off here.</small>
      </details>}
      {!!switches.length && <div className="row">{switches.map((s, i) => <button key={i} className="link"
        onClick={() => line(s.table, s.line)}>{s.table === 'layer' ? 'Virtual' : 'Physical'} {s.line} · Crv{s.kind} · Axis {s.axis}</button>)}</div>}
      <div className="row">
        <select aria-label="Copy destination" value={copy} onChange={e => target(+e.target.value)}>
          <option value={-1}>Copy to…</option>
          {uses.map((use, i) => <option key={i} value={i} disabled={i === index || inUse(use)}>
            Curve {i + 1}{inUse(use) ? ' · in use' : ''}</option>)}
        </select>
        <button className="btn" disabled={!canCopy} onClick={() =>
          ed.edit(b => copyNgCurve(b, index, copy), 'static', undefined, () => { choose(copy); target(-1); })}>
          <Copy/>Copy gains</button>
      </div>
      {canCopy && <p className="dim">Replaces all ten points in curve {copy + 1}.{!!uses[copy].assigned.length && ' Review disabled assignments before enabling this curve.'}</p>}
    </section>
    <GainTools key={index} index={index} points={now.points} block={ed.block} original={ed.original.subarray(at, at + 10)}
      source={ed.workspace} routing={describeNgCurve(uses[index])} paste={save}
      label={x => x + '% travel'} save={save}
      gain={(i, k) => ed.edit(b => setNgGain(b, index, i, k), 'static', 'ng-curve/' + index + '/' + i)}
      restore={() => save(was.points)}/>
  </div>;
}
