import { useEffect, useMemo, useState } from 'react';
import { Activity } from 'lucide-react';
import type { Editor } from '../App';
import { axisInfo } from '../core/input';
import { deadzonePlan, OutputRange } from '../core/deadzones';
import type { Transport } from '../core/protocol';
import { Modal, Notice, Numeric, Toggle } from './shared';
import { Sections } from './Settings';

function Percent({ old, next }: { old: number; next: number }) {
  return <span>{old / 10}%{old !== next && <strong> → {next / 10}%</strong>}</span>;
}

export function DeadzoneTuner({ ed, output, transport, close }: {
  ed: Editor; output: number; transport?: Transport; close: () => void;
}) {
  const b = ed.block;
  const current = axisInfo(b, output);
  const [selected, pick] = useState(() => new Set(current.enabled ? [output] : []));
  const [mode, setMode] = useState(0);
  const [centre, setCentre] = useState(0);
  const [ends, setEnds] = useState(0);
  const [applyCentre, enableCentre] = useState(current.centred);
  const [applyEnds, enableEnds] = useState(!current.centred);
  const [running, record] = useState(false);
  const [sample, show] = useState<OutputRange>();
  const { rows, changes } = useMemo(() => deadzonePlan(b, selected, {
    relative: mode === 0, centre: applyCentre ? centre : undefined, ends: applyEnds ? ends : undefined,
  }), [b, selected, mode, applyCentre, applyEnds, centre, ends]);
  useEffect(() => {
    if (!running || !transport?.onInput) return;
    const result = new OutputRange(ed.original, transport.inputLayout);
    const stop = transport.onInput((id, raw) => result.sample(id, raw));
    const timer = setTimeout(() => { record(false); show(result); }, 3000);
    return () => { stop(); clearTimeout(timer); };
  }, [running, transport, ed.original]);
  const min = mode ? 0 : -25;
  const sampleLabel = !sample ? '' : sample.samples.every(n => n < 2) ? 'Too few reports. Check the controller or use Input monitor.' :
    sample.count + ' reports. Ranges show the current controller output with its existing deadzones and curves.';
  return <Modal title="Tune deadzones" onClose={close} wide>
    <div className="spread">
      <Sections label="Adjustment" names={['Adjust by', 'Set to']} selected={mode}
        select={n => { if (n !== mode) { setMode(n); setCentre(0); setEnds(0); } }}/>
      <small>{mode ? 'Percent' : 'Percentage points'} · 0.1 steps · 0–25% limits</small>
    </div>
    <div className="tune-fields">
      <div className="spread">
        <Toggle label="Centre" checked={applyCentre} set={enableCentre}/>
        <Numeric label="Centre amount" min={min} max={25} step={0.1} disabled={!applyCentre} value={centre} set={setCentre}/>
      </div>
      <div className="spread">
        <Toggle label="Ends" checked={applyEnds} set={enableEnds}/>
        <Numeric label="Ends amount" min={min} max={25} step={0.1} disabled={!applyEnds} value={ends} set={setEnds}/>
      </div>
    </div>
    <p>Choose Centre for spring-centred axes and Ends for both extremes. To change a circular pair’s shared centre, select its primary axis.</p>
    <div className="spread">
      <strong>Enabled axes</strong>
      <div className="row">
        <button className="link" onClick={() => pick(new Set(rows.map(r => r.i)))}>Select all</button>
        <button className="link" onClick={() => pick(new Set(rows.filter(r => r.axis.centred).map(r => r.i)))}>Centred only</button>
        <button className="link" onClick={() => pick(new Set())}>Clear</button>
      </div>
    </div>
    <div className="tune-rows">
      {rows.map(({ i, axis, linked, beforeLow, low, beforeHigh, high }) => {
        const observed = sample?.percent(ed.original, i);
        const primary = linked === null ? undefined : rows.find(r => r.i === linked && r.linked === null);
        return <label key={i} className="tune-axis">
          <input aria-label={'Tune axis ' + (i + 1)} type="checkbox" checked={selected.has(i)}
            onChange={e => { const next = new Set(selected); if (e.target.checked) next.add(i); else next.delete(i); pick(next); }}/>
          <span><b>{i + 1} · {axis.name}</b>{!axis.visible && <small>Hidden</small>}
            {observed && sample && sample.samples[i] >= 2 && <small>{i >= 8 && 'Report ' + sample.source[i] + ' · '}Observed {observed.low.toFixed(2)}–{observed.high.toFixed(2)}%</small>}</span>
          <span><small>{linked !== null ? 'Shared with ' + (linked + 1) : axis.centred ? 'Centre' : 'Low end'}</small>
            {linked === null ? <Percent old={beforeLow} next={low}/> :
              primary ? <Percent old={primary.beforeLow} next={primary.low}/> : 'Check pairing'}</span>
          <span><small>{axis.centred ? 'Ends' : 'High end'}</small><Percent old={beforeHigh} next={high}/></span>
        </label>;
      })}
      {!rows.length && <Notice>Enable an output first.</Notice>}
    </div>
    {transport?.onInput && <>
      <div className="row">
        <button className="btn" disabled={running} onClick={() => { show(undefined); record(true); }}>
          <Activity/>{running ? 'Measuring…' : 'Measure rest · 3 s'}</button>
        <small>Leave the controls still. Each channel needs two matching samples.</small>
      </div>
      {sample && <small role="status">{sampleLabel}</small>}
    </>}
    <div className="actions">
      <button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={running || !changes.length}
        onClick={() => ed.edit(d => { for (const { offset, value } of changes) d[offset] = value; }, 'verified', undefined, close)}>
        Apply to draft
      </button>
    </div>
  </Modal>;
}
