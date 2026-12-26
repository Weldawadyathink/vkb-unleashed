import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, RotateCcw, Trash2 } from 'lucide-react';
import type { Editor } from '../App';
import { type LiveState } from '../core/input';
import { clearLogic, hasPulse, logicBase, logicExtension, logicFields, logicGroup, logicOutputCount, logicTarget, LOGIC_COUNT, OPERATIONS, pulseDuration, setLogicType, unavailableLogic } from '../core/logic';
import { logicGraph } from '../core/logicGraph';
import { ArrangeLogic, LogicConnections } from './LogicConnections';
import { hex } from '../core/bytes';
import { RecordClipboard } from './RecordClipboard';
import { Settings } from './Settings';
import { Notice, range } from './shared';

const colors = ['#97abba', '#5edfc2', '#a898fc', '#e5aa62', '#67c7f8', '#f291ae', '#cee27d', '#ee7a64'];
const descriptions: Record<number, string> = {
  1: 'A jumper passes the selected input to another line or layer. Use Invert result for a logical NOT.',
  8: 'Set holds the output on until Reset is active.',
  9: 'Toggle changes the output on each press while Reset is inactive.',
  10: 'Set or reset the output, or change it with each Toggle press.',
  11: 'On a clock edge, J sets and K resets the output. Both together toggle it.',
  12: 'The clock edge copies Data to the output. Reset clears the result.',
  13: 'Count through the selected range. Use Multi for a series of outputs, or Single for a wrap signal.',
  14: 'The result turns on above the threshold. Hysteresis reduces chatter at the boundary.',
  15: 'The result turns on inside the range between the thresholds.',
  16: 'Give the switch a unique number. Use that number in a ButtonM or encoder assignment. Shift selects another set of positions.',
  17: 'Divide axis travel into zones. Edge 1 uses two outputs for direction. Edge 2 pulses a line on entry. Zone holds it while inside.',
  18: 'Choose the waveform and its enable input. Verify amplitude, bias and timing on the target controller.',
};

export function Logic({ ed, live, index, select, line }: {
  ed: Editor; live: LiveState | null; index: number; select: (i: number) => void; line: (i: number) => void;
}) {
  const [arrange, openArrange] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const b = ed.block, at = logicBase(index), ext = logicExtension(index);
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (!el || !list.current) return;
    const rect = el.getBoundingClientRect(), box = list.current.getBoundingClientRect();
    if (rect.top < box.top || rect.bottom > box.bottom) list.current.scrollTop += rect.top - box.top - (box.height - rect.height) / 2;
  }, [index]);
  const nodes = useMemo(() => logicGraph(b), [b]);
  const op = nodes[index].op;
  const { fields, output, pulse, group } = logicFields(b, index);
  const unavailable = unavailableLogic(b, op);
  const duration = pulseDuration(b, index), width = logicOutputCount(b, index);
  const changed = (i: number) => {
    const off = logicBase(i), extra = logicExtension(i);
    return b.subarray(off, off + 8).some((v, n) => v !== ed.original[off + n]) ||
      hasPulse(b) && b.subarray(extra, extra + 4).some((v, n) => v !== ed.original[extra + n]);
  };
  return <div className="mapping-layout">
    <section className="panel line-browser">
      <h3>Boolean records</h3>
      <div className="line-list" ref={list}>{range(LOGIC_COUNT).map(i => {
        const fn = nodes[i].op, color = logicGroup(b, i);
        return <button key={i} aria-pressed={i === index} aria-label={'Record ' + (i + 1)} title={nodes[i].issues.join(' ')} onClick={() => select(i)}
          className={(changed(i) ? 'edited ' : '') + (live?.booleans?.has(i + 1) ? 'held' : '')}>
          <code>{i + 1}{nodes[i].issues.length > 0 && <b className="warn-text"> !</b>}</code><span>{OPERATIONS[fn] ?? 'Stored ' + fn}{!!fn && <small>{color > 1 && <b className="logic-color" style={{ color: colors[color - 1] }}>G{color} · </b>}{logicTarget(b, i)}</small>}</span><i/>
        </button>;
      })}</div>
    </section>
    <div className="line-detail">
      <div className="spread">
        <h2>Record {index + 1} {live?.booleans?.has(index + 1) && <span className="pill ok">Active</span>}</h2>
        <div className="row">
        <RecordClipboard area="logic" ed={ed} index={index} select={select}/>
        {!!op && !!OPERATIONS[op] && <button className="btn" onClick={() => openArrange(true)}><Copy/>Arrange</button>}
        <select aria-label="Boolean function" value={op} onChange={e => {
          const n = +e.target.value;
          ed.edit(d => setLogicType(d, index, n), 'static');
        }}>
          {!OPERATIONS[op] && <option value={op}>Stored function {op}</option>}
          {OPERATIONS.map((s, n) => <option key={n} value={n} disabled={!!unavailableLogic(b, n)}>{s}</option>)}
        </select>
        </div>
      </div>
      {arrange && <ArrangeLogic ed={ed} index={index} select={select} close={() => openArrange(false)}/>}
      <LogicConnections key={index + '/' + op} ed={ed} live={live} node={nodes[index]} index={index} select={select} line={line}/>
      {!op ? <section className="panel"><h3>Build a rule</h3>
        <p>Choose a function to combine button layers, shifts, axes and other records. Route the result to a spare line, or leave it available only to other rules.</p>
        <p className="dim">For a two-button chord, choose AND, select both physical contacts and route the output to a virtual line. Assign the result under Assignments.</p>
      </section> : unavailable ? <Notice>{unavailable} Stored values are preserved until you select another function.</Notice> : op >= OPERATIONS.length ? <Notice>Unrecognized function. Its bytes are preserved until you choose a replacement.</Notice> :
        <>
          {descriptions[op] && <Notice>{descriptions[op]}{op > 7 && ' Experimental. Check the result in the input monitor.'}</Notice>}
          <div className="mapping-panels" key={index}>
            <section className="panel"><h3>Inputs</h3><Settings ed={ed} fields={fields}/></section>
            <section className="panel"><h3>Result · {logicTarget(b, index)}</h3><Settings ed={ed} fields={output}/>
              {width > 1 && b[at + 3] < 128 && <p className="dim">Uses lines {b[at + 3] + 1}–{b[at + 3] + width}</p>}
              {pulse.length > 0 && <><h3>Timing</h3><Settings ed={ed} fields={duration || (b[ext] & 8) ? pulse : pulse.slice(0, 1)}/>
                {!!duration && <p className="dim">Total time · {duration.toLocaleString()} ms</p>}
              </>}
              {group.length > 0 && <div className="logic-groups" role="group" aria-label="Color group">
                <h3>Color group</h3>
                <div>{colors.map((color, n) => <button key={n} type="button" aria-label={'Color group ' + (n + 1)}
                  aria-pressed={logicGroup(b, index) === n + 1} style={{ color }}
                  onClick={() => ed.edit(d => group[0].write(d, n + 1), 'static')}>{n + 1}</button>)}</div>
              </div>}
            </section>
          </div>
        </>}
      <div className="spread">
        <code>{hex(b.subarray(at, at + 8))} {hasPulse(b) && '· ' + hex(b.subarray(ext, ext + 4))}</code>
        <div className="row">
          <button className="btn ghost" disabled={!changed(index)} onClick={() => ed.edit(d => clearLogic(d, index, ed.original))}><RotateCcw/>Reset record</button>
          <button className="btn" disabled={!op} onClick={() => ed.edit(d => clearLogic(d, index), 'static')}><Trash2/>Clear record</button>
        </div>
      </div>
    </div>
  </div>;
}
