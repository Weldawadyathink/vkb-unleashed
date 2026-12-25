import { useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import type { Editor } from '../App';
import { type LiveState } from '../core/input';
import { clearLogic, hasPulse, logicBase, logicExtension, logicFields, logicTarget, logicType, LOGIC_COUNT, OPERATIONS, setLogicType } from '../core/logic';
import { hex } from '../core/bytes';
import { Settings } from './Settings';
import { Notice, range } from './shared';

export function Logic({ ed, live }: { ed: Editor; live: LiveState | null }) {
  const [index, select] = useState(0);
  const b = ed.block, at = logicBase(index), ext = logicExtension(index);
  const op = logicType(b, index);
  const { fields, output, pulse } = logicFields(b, index);
  const changed = (i: number) => {
    const off = logicBase(i), extra = logicExtension(i);
    return b.subarray(off, off + 8).some((v, n) => v !== ed.original[off + n]) ||
      hasPulse(b) && b.subarray(extra, extra + 4).some((v, n) => v !== ed.original[extra + n]);
  };
  return <div className="mapping-layout">
    <section className="panel line-browser">
      <h3>Boolean records</h3>
      <div className="line-list">{range(LOGIC_COUNT).map(i => {
        const fn = logicType(b, i);
        return <button key={i} aria-pressed={i === index} aria-label={'Record ' + (i + 1)} onClick={() => select(i)}
          className={(changed(i) ? 'edited ' : '') + (live?.booleans?.has(i + 1) ? 'held' : '')}>
          <code>{i + 1}</code><span>{OPERATIONS[fn] ?? 'Stored ' + fn}{!!fn && <small>{logicTarget(b, i)}</small>}</span><i/>
        </button>;
      })}</div>
    </section>
    <div className="line-detail">
      <div className="spread">
        <h2>Record {index + 1} {live?.booleans?.has(index + 1) && <span className="pill ok">Active</span>}</h2>
        <select aria-label="Boolean function" value={op} onChange={e => {
          const n = +e.target.value;
          ed.edit(d => setLogicType(d, index, n), 'static');
        }}>
          {!OPERATIONS[op] && <option value={op}>Stored function {op}</option>}
          {OPERATIONS.map((s, n) => <option key={n} value={n}>{s}</option>)}
        </select>
      </div>
      {!op ? <section className="panel"><h3>Build a rule</h3>
        <p>Choose a function to combine button layers, shifts, axes and other records. Route the result to a spare line, or leave it available only to other rules.</p>
        <p className="dim">For a two-button chord, choose AND, select both physical contacts and route the output to a virtual line. Assign the result under Assignments.</p>
      </section> : op >= OPERATIONS.length ? <Notice>Unrecognized function. Its bytes are preserved until you choose a replacement.</Notice> :
        <>
          {op === 1 && <Notice kind="warn">Firmware tests showed pass-through for this function. Use Invert result to request an inversion.</Notice>}
          {op > 7 && <Notice>Advanced functions are experimental. Test the output in the input monitor after writing.</Notice>}
          <div className="mapping-panels" key={index}>
            <section className="panel"><h3>Inputs</h3><Settings ed={ed} fields={fields}/></section>
            <section className="panel"><h3>Result · {logicTarget(b, index)}</h3><Settings ed={ed} fields={output}/>
              {pulse.length > 0 && <><h3>Timing</h3><Settings ed={ed} fields={pulse}/></>}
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
