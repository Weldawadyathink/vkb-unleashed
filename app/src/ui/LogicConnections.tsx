import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { Editor } from '../App';
import type { LiveState } from '../core/input';
import { buttonRoutes } from '../core/buttonRoutes';
import { ledCount } from '../core/lighting';
import { destination, logicBase, logicOutputCount, logicTarget, logicType, LOGIC_COUNT, OPERATIONS } from '../core/logic';
import { type LogicNode, signalLabel, signalLevel, truthTable } from '../core/logicGraph';
import { type LogicAction, planLogicEdit } from '../core/logicOrder';
import { outputName } from '../core/outputs';
import { ngLightLink } from '../core/v20Lighting';
import { Diff } from './Diff';
import { messageOf, Modal, Notice, range } from './shared';

type Selection = { ed: Editor; index: number; select: (n: number) => void };

export function ArrangeLogic({ ed, index, select, close }: Selection & { close: () => void }) {
  const b = ed.block;
  const [action, change] = useState<LogicAction>('copy');
  const [target, choose] = useState(() => range(LOGIC_COUNT).find(i => !logicType(b, i)) ?? (index + 1) % LOGIC_COUNT);
  const preview = useMemo(() => {
    try { return planLogicEdit(b, index, target, action); } catch (e) { return { error: messageOf(e), next: undefined }; }
  }, [b, index, target, action]);
  const apply = () => {
    if (!preview.next) return;
    const next = preview.next;
    close();
    ed.edit(d => d.set(next), 'static', undefined, () => select(target));
  };
  return <Modal wide title={'Arrange record ' + (index + 1)} onClose={close}>
    <div className="settings-grid">
      <label className="field">Operation<select value={action} onChange={e => change(e.target.value as LogicAction)}>
        <option value="copy">Copy</option><option value="move">Move</option><option value="swap">Swap</option>
      </select></label>
      <label className="field">Destination record<select value={target} onChange={e => choose(+e.target.value)}>
        {range(LOGIC_COUNT).map(i => <option key={i} value={i} disabled={i === index}>
          {i + 1} · {OPERATIONS[logicType(b, i)] ?? 'Unknown'}</option>)}
      </select></label>
    </div>
    <p>{action === 'copy' ? 'Duplicate into an inactive slot. The copy uses the same inputs and outputs. Reassign its destination before writing.' :
      action === 'move' ? 'Insert at the new position and slide intervening records. Check processing order after moving.' :
        'Exchange the two slots, leaving all other positions in place.'}</p>
    {preview.next ? <>
      <Notice>{preview.records} record positions · {preview.inputs} linked inputs · {preview.events} LED references
        {action !== 'copy' && <div>Direct Boolean and LED references follow their records. Check any external references separately.</div>}</Notice>
      <Diff before={b} after={preview.next}/>
    </> : <Notice kind="warn">{preview.error}</Notice>}
    <div className="actions"><button className="btn ghost" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!preview.next} onClick={apply}>Apply to draft</button></div>
  </Modal>;
}

export type LogicSelection = Omit<Selection, 'ed'> & {
  clipboard?: React.ReactNode;
  ed: Editor | (Pick<Editor, 'block' | 'original' | 'edit'> & { openLight: (id: number) => void });
  live: LiveState | null; line: (n: number, layer: number) => void;
};

export function LogicConnections({ ed, index, select, node, live, line }: LogicSelection & { node: LogicNode }) {
  const b = ed.block, at = logicBase(index, b), target = b[at + 3], width = logicOutputCount(b, index);
  const ng = 'openLight' in ed;
  const light = (id: number) => ng ? ed.openLight(id) : ed.go('leds', id);
  const modal = useMemo(() => node.op === 16 && !ng
    ? Array.from(buttonRoutes(b).values()).filter(m => m.records.includes(index))
    : [], [b, index, ng, node.op]);
  const table = useMemo(() => truthTable(b, index), [b, index]);
  const levels = node.inputs.map(s => signalLevel(s, live));
  const matches = table.findIndex(row => row.inputs.every((on, j) => on === levels[j]));
  const [choice, simulate] = useState<number | null>(null);
  const selected = choice ?? matches;
  if (!node.op && !node.consumers.length && !node.lights.length) return null;
  const linked = (i: number) => <button className="link" type="button" aria-label={'Open record ' + (i + 1)} key={i} onClick={() => select(i)}>Record {i + 1}</button>;
  return <section className="panel logic-connections">
    <div className="spread"><h3>Connections</h3>
      {live?.booleans && <span className={'pill ' + (live.booleans.has(index + 1) ? 'ok' : '')}>
        Controller · {live.booleans.has(index + 1) ? 'On' : 'Off'}</span>}
    </div>
    {!!node.issues.length && <Notice kind="warn">{node.issues.map((note, n) => <div key={n}>{note}</div>)}</Notice>}
    <div className="logic-flow">
      <div>
        {node.inputs.map((s, j) => {
          const label = signalLabel(s);
          const known = s.layer < (ng ? 3 : 4) && s.number <= 128;
          const name = !ng && known && s.width === 1 && ed.controls.get(s.number)?.name;
          const led = !ng && s.layer === 7 && s.number <= ledCount(b);
          return <div key={s.slot} className="logic-port">
            <span>{s.name}</span>
            {known || led ? <button type="button" className="link" onClick={() => led ? light(s.number - 1) : line(s.number - 1, s.layer)}>
              {label}{name && ' · ' + name}</button> : s.layer === 6 && s.width === 1 && s.number <= LOGIC_COUNT ?
              linked(s.number - 1) : <b>{label}</b>}
            {levels[j] !== undefined && <small className={levels[j] ? 'signal-on' : ''}>{levels[j] ? 'On' : 'Off'}</small>}
          </div>;
        })}
        {!node.inputs.length && <strong>{OPERATIONS[node.op] ?? 'Unknown function'}</strong>}
        {node.inputs.some(s => s.layer === 6 && s.width > 1) && <div className="row">{node.reads.map(linked)}</div>}
      </div>
      <ArrowRight size={18} aria-hidden="true"/>
      <div>
        {!!node.op && <div className="logic-port">
          {target < 128 && width ? <button className="link" onClick={() => line(target, destination(b, at))}>
            {logicTarget(b, index)}{width > 1 ? '–' + (target + width) : ng ? '' : ' · ' + outputName(b, target)}</button>
            : <strong>{logicTarget(b, index)}</strong>}
        </div>}
        {!!modal.length && <div className="logic-port"><span>Controls</span>
          {modal.map(m => <button className="link" key={m.source} onClick={() => line(m.source - 1, 0)}>ButtonM on line {m.source}</button>)}
        </div>}
        {(node.consumers.length > 0 || node.lights.length > 0) && <div className="logic-port"><span>Used by</span>
          {node.consumers.map(linked)}
          {node.lights.map(n => <button className="link" key={'led' + n} onClick={() => light(n)}>
            {ng ? ngLightLink(n).label : 'LED event ' + (n + 1)}</button>)}
        </div>}
      </div>
    </div>
    {table.length > 0 && <details className="logic-truth">
      <summary>Truth table{selected >= 0 && <span> · {choice === null ? 'Live inputs' : 'Test inputs'} → {table[selected].result ? 'On' : 'Off'}</span>}</summary>
      <p>Select a row to try its inputs. Includes inversion. Excludes edge triggers, timing and extra outputs. No signals are sent.</p>
      <div className="logic-truth-grid" style={{ gridTemplateColumns: 'repeat(' + (node.inputs.length + 1) + ',1fr)' }}>
        {node.inputs.map(s => <span key={s.slot}>{s.name}</span>)}<span>Result</span>
        {table.map(({ inputs, result }, k) =>
          <button key={k} type="button" onClick={() => simulate(k)} aria-pressed={selected === k}
            aria-label={'Test ' + inputs.map(v => v ? 'on' : 'off').join(' ') + ' gives ' + (result ? 'on' : 'off')}>
            {[...inputs, result].map((v, j) => <b key={j} className={v ? 'signal-on' : ''}>{v ? 'On' : 'Off'}</b>)}
          </button>)}
      </div>
      {choice !== null && <button className="link" onClick={() => simulate(null)}>{matches < 0 ? 'Clear test inputs' : 'Follow live inputs'}</button>}
    </details>}
  </section>;
}
