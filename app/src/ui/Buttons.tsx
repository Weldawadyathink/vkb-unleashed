import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, CornerDownRight, RotateCcw } from 'lucide-react';
import type { Editor } from '../App';
import { assignments } from '../core/assignments';
import { hex } from '../core/bytes';
import { type LiveState } from '../core/input';
import { assignOutput, fieldsForOutput, keyboardShortcut, outputConfidence, outputLabels, outputName, outputOf, type Output } from '../core/outputs';
import { assignPhysical, extensionEntry, functions, hasExtension, physicalOf, physicalRadios, physicalSettings,
  resetLine, unavailableFunction, type Physical } from '../core/physical';
import { logicalEntry, physicalEntry, physicalFunction } from '../core/schema';
import { Settings } from './Settings';
import { EncoderTable } from './EncoderTable';
import { KeyboardCapture } from './KeyboardCapture';
import { Modal, Notice, Numeric, Toggle } from './shared';
import { CLASSIC_SIZE } from '../core/block';
import { RecordClipboard } from './RecordClipboard';
import { SyncMembers } from './SyncMembers';
import { RadioMembers } from './RadioMembers';
import { ButtonRoutes } from './ButtonRoutes';
import { ButtonGroup } from './ButtonGroup';
import { Logic } from './Logic';
import { miniSwitchWarnings } from '../core/miniSwitch';

export function Buttons({ ed, live }: { ed: Editor; live: LiveState | null }) {
  const [logic, showLogic] = useState(ed.selection?.tab === 1);
  const [record, selectRecord] = useState(ed.selection?.record ?? 0);
  const [group, editGroup] = useState(false);
  const [line, select] = useState(ed.index ?? 0);
  const [filter, setFilter] = useState(ed.index === undefined ? 'mapped' : 'all');
  const [query, search] = useState('');
  const [follow, setFollow] = useState(false);
  const lastPress = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const goToLine = (n: number) => {
    select(n); search(''); setFilter('all'); showLogic(false);
    requestAnimationFrame(() => {
      title.current?.focus({ preventScroll: true });
      title.current?.scrollIntoView({ block: 'center' });
    });
  };
  const { block, original } = ed;
  const rows = useMemo(() => assignments(block, original, ed.controls), [block, ed.controls, original]);

  useEffect(() => {
    const event = live?.monitor.lastPress;
    if (!event || event.n === lastPress.current) return;
    lastPress.current = event.n;
    if (follow && !logic && !document.querySelector('dialog[open]') && !document.activeElement?.matches('select, input[type=number], input[type=text]')) {
      select(event.control - 1); search(''); setFilter('all');
    }
  }, [live, follow, logic]);

  useEffect(() => {
    if (!list.current) return;
    const active = list.current.querySelector<HTMLElement>('[aria-pressed=true]');
    if (active) {
      const rect = active.getBoundingClientRect(), box = list.current.getBoundingClientRect();
      if (rect.top < box.top || rect.bottom > box.bottom) list.current.scrollTop += rect.top - box.top - (box.height - rect.height) / 2;
    }
  }, [line, filter, logic]);

  const visible = rows.filter(r => (filter === 'all' || (filter === 'changes' ? r.changed : r.active)) &&
    r.text.includes(query.trim().toLowerCase()));
  const row = rows[line];

  return <>
    <div className="spread">
      <div className="seg">
        <button className={!logic ? 'on' : ''} onClick={() => showLogic(false)}>Assignments</button>
        {block.length !== CLASSIC_SIZE && <button className={logic ? 'on' : ''} onClick={() => showLogic(true)}>Boolean logic</button>}
      </div>
      {!logic && <div className="row">
        {live && <Toggle label="Select what I press" checked={follow} set={setFollow}/>}
        <button className="btn" onClick={() => ed.rename(line + 1)}>Control names</button>
        <RecordClipboard area="buttons" ed={ed} index={line} select={n => { select(n); search(''); setFilter('all'); }}/>
        <button className="btn" onClick={() => editGroup(true)}><Copy/>Edit range</button>
      </div>}
    </div>
    {group && <ButtonGroup ed={ed} live={live} line={line} close={() => editGroup(false)}
      select={n => { select(n); search(''); setFilter('changes'); }}/>}
    {logic ? <Logic ed={ed} live={live} index={record} select={selectRecord}
      line={goToLine}/> : <div className="mapping-layout">
      <section className="panel line-browser">
        <div className="line-filters">
          <input aria-label="Find line" placeholder="Find a control or output" value={query} onChange={e => search(e.target.value)}/>
          <select value={filter} aria-label="Show lines" onChange={e => setFilter(e.target.value)}>
            <option value="mapped">In use</option><option value="all">All 128</option><option value="changes">Edited</option>
          </select>
        </div>
        <div className="line-list" ref={list}>
          {visible.map(r => <button key={r.i} className={(r.changed ? 'edited ' : '') + (live?.lines.has(r.i + 1) ? 'held' : '')}
            aria-pressed={line === r.i} aria-label={'Line ' + (r.i + 1) + ' ' + (r.wired?.name ?? r.job)} onClick={() => select(r.i)}>
            <code>{r.i + 1}</code>
            <span>{r.wired?.name ?? r.job}<small>{r.output}</small></span>
            <i/>
          </button>)}
          {!visible.length && <div className="empty">No matching lines.</div>}
        </div>
      </section>
      <section className="line-detail">
        <div className="spread">
          <div><h2 ref={title} tabIndex={-1}>{row.wired?.name ?? 'Line ' + (line + 1)} {row.changed && <span className="pill ok">Edited</span>}</h2>
            <small>{row.wired?.owner ?? 'Controller'}{row.wired?.detected && ' · ' + row.wired.detected} · {row.job} → {row.output}</small></div>
          <div className="row record-pick">
            <button className="icon-btn" aria-label="Previous line" disabled={!line} onClick={() => select(line - 1)}><ChevronLeft/></button>
            <Numeric label="Line number" min={1} max={128} value={line + 1} set={v => select(v - 1)}/>
            <button className="icon-btn" aria-label="Next line" disabled={line === 127} onClick={() => select(line + 1)}><ChevronRight/></button>
          </div>
        </div>
        <div className="mapping-panels">
          <PhysicalPanel key={'p' + line} ed={ed} n={line} select={select} owner={row.owner} on={live?.lines.has(line + 1)}/>
          <OutputPanel key={'l' + line} ed={ed} n={line} on={live?.logical?.has(line + 1)}/>
        </div>
        <ButtonRoutes block={block} index={line} live={live} select={goToLine}
          record={n => { selectRecord(n); showLogic(true); }}/>
        <div className="spread">
          <small>Editing the physical function and logical output on line {line + 1}.</small>
          <button className="btn ghost" disabled={!row.changed} onClick={() => ed.edit(b => resetLine(b, ed.original, line))}><RotateCcw/>Reset line</button>
        </div>
      </section>
    </div>}
  </>;
}

function PhysicalPanel({ ed, n, select, owner, on }: { ed: Editor; n: number; select: (i: number) => void; owner: number; on?: boolean }) {
  const [pair, confirm] = useState<'inline' | 'encoder'>();
  const b = ed.block, at = physicalEntry(n), ext = extensionEntry(n);
  const kind = physicalOf(b, n), fn = physicalFunction(b, n);
  const set = (id: Physical) => {
    if (id === 'encoder' || id === 'inline') { confirm(id); return; }
    ed.edit(d => assignPhysical(d, n, id), ['button', 'hat', 'shift', 'none'].includes(id) ? 'verified' : 'static');
  };
  const classic = b.length === CLASSIC_SIZE;
  const unsupported = unavailableFunction(b, kind);
  const fields = owner === n ? physicalSettings(b, n, ed.original) : [];
  const record = hex(b.subarray(at, at + (fn.wide && owner === n ? 4 : 2)));
  return <section className="panel">
    <h3>Physical function <span className={'pill ' + (on ? 'ok' : '')}>{on ? 'Pressed' : 'Input'}</span></h3>
    {owner !== n ? <>
      <p className="dim">This contact is the second half of a two-line record. Its output remains independently editable.</p>
      <button className="btn" onClick={() => select(owner)}>Edit line {owner + 1}</button>
    </> : <>
      <select className="full" aria-label="Physical function" value={kind} onChange={e => set(e.target.value as Physical)}>
        {(!Object.hasOwn(functions, kind) || unsupported) && <option value={kind}>{fn.kind} · preserved</option>}
        {Object.entries(functions).map(([id, label]) => unavailableFunction(b, id) ? null :
          <option key={id} value={id} disabled={(id === 'encoder' && !!(n % 2)) || (id === 'inline' && n % 8 === 7)}>{label}</option>)}
      </select>
      {unsupported && <Notice>{unsupported} The stored record is preserved until you replace it.</Notice>}
      {kind === 'encoder' && (n < 127 ? <p className="dim">Paired with line {n + 2}. Outputs are configured on their destination lines.</p> :
        <Notice kind="warn">An encoder cannot start on the last line. Choose a different function to repair this entry.</Notice>)}
      {kind === 'inline' && classic && (n % 8 === 7 ?
        <Notice kind="warn">A Classic Boolean pair cannot span two registers. Choose a different function to repair this entry.</Notice> :
        <p className="dim">Paired with line {n + 2}. Both physical assignments share this operation. Each line keeps its own logical output.</p>)}
      {kind === 'mini' && <>
        {miniSwitchWarnings(b, n + 1).map(note => <Notice kind="warn" key={note}>{note}</Notice>)}
        {([3, 4].includes((b[at + 1] >> 2) & 7)) && <p className="dim">The selected modifier controls this switch even when the physical button is released.</p>}
      </>}
      {kind === 'tempo' && <p className="dim">Tempo threshold {[100, 150, 200, 250, 300, 400, 500, 1000][(b[0x1a] >> 4) & 7]} ms · pulse {b[0x14]} ms.</p>}
      {kind === 'toggle' && <p className="dim">Close for a pulse on this line. Open for a pulse on the release line.</p>}
      {kind === 'shift' && <p className="dim">Assign the shifted lines on each button, or use the diagram to choose shifted outputs.</p>}
      {kind === 'replica' && (b[at + 1] & 127) === n && <Notice kind="warn">A replica should refer to a different contact.</Notice>}
      <Settings ed={ed} fields={fields}/>
      {kind === 'alt' && <p className="dim">Use Pulse and Start on together to include this latch in Synchronize.</p>}
      {kind === 'sync' && <SyncMembers ed={ed} index={n} select={select}/>}
      {kind === 'radio' && <RadioMembers ed={ed} table={physicalRadios} index={n} select={select}/>}
      {kind === 'encoder' && n < 127 && (b[ext] & 128) !== 0 && <EncoderTable ed={ed} line={n + 1}/>}
      {fields.some(f => f.conf !== 'verified') && <small>Some parameters depend on firmware and have only been checked against vendor software.</small>}
    </>}
    <div className="binary-summary"><code>{record}</code>
      {hasExtension(b) && <code>Ext {hex(b.subarray(ext, ext + 2))}</code>}</div>
    {pair && <Modal title="Reserve two physical lines?" onClose={() => confirm(undefined)}>
      <p>{pair === 'inline' ? 'A Classic Boolean function' : 'An encoder'} uses adjacent contacts. This replaces physical functions on lines {n + 1} and {n + 2}. Both logical outputs will be kept.</p>
      <Notice>Line {n + 2} currently uses {physicalFunction(b, n + 1).kind} {ed.controls.get(n + 2)?.name}.</Notice>
      <div className="actions"><button className="btn" onClick={() => confirm(undefined)}>Cancel</button>
        <button className="btn primary" onClick={() => { confirm(undefined); ed.edit(d => assignPhysical(d, n, pair, true), 'static'); }}>Use both lines</button></div>
    </Modal>}
  </section>;
}

function OutputPanel({ ed, n, on }: { ed: Editor; n: number; on?: boolean }) {
  const [copy, setCopy] = useState(false), [from, choose] = useState(n > 0 ? n : 2);
  const b = ed.block, at = logicalEntry(n), kind = outputOf(b, n);
  const needs = kind === 'key' && (b[0xb] & 12) !== 12 ? 'virtual keyboard and logical mapping' :
    kind === 'mouse' && !(b[0x2a] & 3) ? 'mouse' :
    kind === 'system' && !(b[0x17] & 1) ? 'system controls' :
    ['media', 'app', 'audio'].includes(kind) && !(b[0x17] & 2) ? 'multimedia interface' : '';
  return <section className="panel">
    <h3>Logical output <span className={'pill ' + (on ? 'ok' : '')}>{on ? 'Active' : 'Output'}</span></h3>
    <select className="full" value={kind} aria-label="Logical output" onChange={e => {
      const id = e.target.value as Output;
      ed.edit(d => assignOutput(d, n, id), outputConfidence(id));
    }}>
      {kind === 'unknown' && <option value="unknown">Stored mapping · preserved</option>}
      {Object.entries(outputLabels).map(([k, name]) => <option key={k} value={k}>{name}</option>)}
    </select>
    <div className="output-summary"><CornerDownRight size={17}/>{outputName(b, n)}</div>
    {kind === 'key' && <KeyboardCapture apply={(key, mods) => ed.edit(d => keyboardShortcut(d, n, key, mods), 'static')}/>}
    <Settings ed={ed} fields={fieldsForOutput(b, n)}/>
    {kind === 'macro' && <button className="btn" onClick={() => ed.go('macros', Math.max(0, Math.min(117, ((b[at + 1] + 1) & 127) - 1)))}>Open macro editor</button>}
    {needs && <Notice>Enable the {needs} in <button className="link" onClick={() => ed.go('device', kind === 'mouse' ? 3 : 0)}>Device settings</button> for this assignment.</Notice>}
    {kind === 'system' && <Notice kind="warn">System controls can suspend, shut down or restart your computer. Check the chosen command before writing.</Notice>}
    {kind === 'auto' && <p className="dim">This line sends joystick button {n + 1} when activated.</p>}
    {kind === 'button' && n === 127 && <p className="dim">Use Auto to send button 128. Explicit numbers stop at 127.</p>}
    <div className="binary-summary"><code>{hex(b.subarray(at, at + 2))}</code>
      <button className="link" onClick={() => setCopy(true)}><Copy size={13}/> Copy from line</button></div>
    {copy && <Modal title="Copy logical output" onClose={() => setCopy(false)}>
      <label className="field">Source line<Numeric min={1} max={128} value={from} set={choose}/></label>
      <p>Replace the output on line {n + 1} with <b>{outputName(b, from - 1)}</b>. An Auto assignment follows the destination line number.</p>
      <div className="actions"><button className="btn" onClick={() => setCopy(false)}>Cancel</button>
        <button className="btn primary" disabled={from === n + 1} onClick={() => {
          const source = logicalEntry(from - 1);
          setCopy(false); ed.edit(d => d.set(b.subarray(source, source + 2), at), 'static');
        }}>Copy output</button></div>
    </Modal>}
  </section>;
}
