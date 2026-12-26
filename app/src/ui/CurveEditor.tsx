import { memo, useMemo, useState } from 'react';
import { Copy } from 'lucide-react';
import type { Editor } from '../App';
import {
  copyCurve, curveChoice, curveMode, curveState, curveSwitches, curveUsers, type CurveSwitch,
  setCurveOn, setCurvePoint, setCurveShape, setGain, setGains, storeGains,
} from '../core/curve';
import { CLASSIC_SIZE } from '../core/block';
import { CURVE_COUNT, CURVE_POINTS, curveBase } from '../core/schema';
import { CurvePlot, GainTools } from './CurveParts';
import { SettingRow } from './Settings';
import { Notice, range, Toggle } from './shared';

function SwitchNotice({ rows, jump, index }: { rows: CurveSwitch[]; jump: Editor['go']; index: number }) {
  const lines = new Map<number, { kind: string; sensors: Set<number> }>();
  for (const { line, numbered, sensor } of rows) {
    if (!lines.has(line)) lines.set(line, { kind: numbered ? 'CrV2' : 'CrV', sensors: new Set() });
    lines.get(line)!.sensors.add(sensor);
  }
  const links = <div className="row">{[...lines].map(([line, { kind, sensors }]) =>
    <button type="button" className="link" key={line} onClick={() => jump('buttons', line - 1)}>
      Line {line} · {kind} · {sensors.size === 1 ? 'Sensor' : 'Sensors'} {[...sensors].join(', ')}
    </button>)}</div>;
  return <Notice kind="warn">
    Button switches can use curve {index + 1} even with the response curve off.
    {lines.size > 4 ? <details><summary>Show {lines.size} button lines</summary>{links}</details> : links}
  </Notice>;
}

export const CurveEditor = memo(function CurveEditor({ ed, n, full = false }: { ed: Editor; n: number; full?: boolean }) {
  const now = useMemo(() => curveState(ed.block, n), [ed.block, n]);
  const was = useMemo(() => curveState(ed.original, n), [ed.original, n]);
  const index = now.index;
  const others = index === null ? [] : curveUsers(ed.block, index).filter(i => i !== n);
  const switches = useMemo(() => curveSwitches(ed.block), [ed.block]);
  const [copy, choose] = useState(-1);
  const mode = <div className="setting-fields">
    {full && ed.block.length !== CLASSIC_SIZE && <SettingRow ed={ed} def={curveChoice(n)}/>}
    <Toggle label="Apply response curve" checked={now.on} disabled={index === null && !now.on}
      set={v => ed.edit(b => setCurveOn(b, n, v))}/>
  </div>;
  if (index === null) return <div>{mode}<Notice>Assign one of the eight stored curves in Axes to edit this sensor.</Notice></div>;

  const shape = (v: number) => ed.edit(b => setCurveShape(b, n, v), 'verified', 'shape/' + n);
  const disabledCopy = copy === index || copy < 0 || !!switches[copy].length || !!curveUsers(ed.block, copy).length;
  return <>
    {mode}
    {!!others.length && <Notice kind="warn">Curve {index + 1} is active on sensor{others.length > 1 ? 's' : ''} {others.map(v => v + 1).join(', ')} too.
      Changes to its gains apply to all of them.</Notice>}
    {!!switches[index].length && <SwitchNotice rows={switches[index]} jump={ed.go} index={index}/>}
    <CurvePlot now={now} was={was} index={index} shape={shape}
      drag={(i, output, group) => ed.edit(b => setCurvePoint(b, n, i, output), 'verified', group)}/>
    {full && <SettingRow ed={ed} def={curveMode(index)}/>}
    {full && ed.block.length !== CLASSIC_SIZE && <>
      <div className="row">
        <select value={copy} onChange={e => choose(+e.target.value)} aria-label="Copy destination">
          <option value={-1}>Copy to…</option>
          {range(CURVE_COUNT).map(i => {
            const active = !!curveUsers(ed.block, i).length;
            const switched = !!switches[i].length;
            return <option key={i} disabled={i === index || active || switched} value={i}>Curve {i + 1}{switched ? ' · button switch' : active ? ' · active' : ''}</option>;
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
  const { index, points, on } = curveState(ed.block, n);
  const switches = useMemo(() => curveSwitches(ed.block), [ed.block]);
  if (index === null) return null;
  const source = curveBase(index);
  const enabled = curveUsers(ed.block, index).map(i => i + 1);
  const lines = [...new Set(switches[index].map(s => s.line))];
  const notes = ['Sensor ' + (n + 1) + (on ? ' · On' : ' · Off')];
  if (enabled.some(i => i !== n + 1)) notes.push('Enabled sensors ' + enabled.join(', '));
  if (lines.length) notes.push('Button lines ' + lines.slice(0, 8).join(', ') + (lines.length > 8 ? '…' : ''));
  return <GainTools key={n + '/' + index} index={index} points={points} block={ed.block}
    source={ed.workspace} routing={notes.join(' · ')} paste={points => ed.edit(b => storeGains(b, n, points))}
    label={x => 'Gain at ' + x + '%'} original={ed.original.subarray(source, source + CURVE_POINTS)}
    save={(p, group) => ed.edit(b => setGains(b, n, p), 'verified', group)}
    gain={(i, k) => ed.edit(b => setGain(b, n, i, k), 'verified', 'curve/' + n + '/' + i)}
    restore={() => ed.edit(b => b.set(ed.original.subarray(source, source + CURVE_POINTS), source))}/>;
});
