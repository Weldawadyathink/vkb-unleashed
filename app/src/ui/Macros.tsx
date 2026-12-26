import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Copy, FolderOpen, ListOrdered, RotateCcw, Trash2 } from 'lucide-react';
import type { Editor } from '../App';
import {
  affectedRows, assignStep, clearRow, columns, enabled, enableBank, hasLegacyMarker, isUsed, macroOptions, macroProblems,
  macros, sequence, setOptions, stepAt, stepFields, stepInfo, stepLabels, TIME_SETS, timing, timingFields, validMarker,
} from '../core/macros';
import { assignOutput, extendedKeys, fieldsForOutput, lineMacro, maxMacro, outputName, shortcutAt, type Output } from '../core/outputs';
import { legacyFields, setLegacyCode } from '../core/legacyTimes';
import { MacroFormat } from './MacroFormat';
import { MacroClipboard } from './MacroClipboard';
import { MacroBuilder } from './MacroBuilder';
import { KeyboardCapture } from './KeyboardCapture';
import { MacroDialogs, type MacroView } from './MacroFiles';
import { Sections, Settings } from './Settings';
import { Issues, Modal, Notice, Numeric, range, Toggle } from './shared';
import type { MacroDraft } from './useMacroDraft';

type Assignments = Pick<Editor, 'block' | 'edit'> & { open: (line: number) => void; name?: (line: number) => string | undefined };

export function Macros(props: MacroView & { assignments?: Assignments; connected?: boolean }) {
  const { bank, session, ed } = props, { block, row } = bank;
  const lines: Assignments | undefined = ed ? {
    block: ed.block, edit: ed.edit, open: i => ed.go('buttons', i), name: i => ed.controls.get(i + 1)?.name,
  } : props.assignments;
  const [tab, show] = useState(0), [col, focus] = useState(0);
  const [audit, inspect] = useState(false);
  const [building, build] = useState(false);
  const [set, select] = useState(0);
  const [query, find] = useState(''), [filter, narrow] = useState('all');
  const list = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const changes = new Set(affectedRows(bank.original, block));
    return macros.map(i => {
      const steps = columns.map(j => stepInfo(block, i, j, bank.legacy)).filter(p => p.kind !== 'auto');
      const opt = macroOptions(block, i);
      return { i, changed: changes.has(i), used: isUsed(block, i), steps, opt,
        search: [i + 1, ...steps.map(p => p.label)].join(' ').toLowerCase() };
    });
  }, [block, bank.original, bank.legacy]);
  const filtered = rows.filter(r => (filter === 'all' || (filter === 'used' ? r.used : r.changed) || row === r.i) &&
    r.search.includes(query.trim().toLowerCase()));
  const opt = rows[row].opt;
  const choose = (n: number, point = 0) => { bank.select(n); focus(point); find(''); show(0); };
  const clock = (i: number) => { select(i); show(1); };
  useEffect(() => {
    const container = list.current, active = container?.querySelector('[aria-pressed=true]');
    if (!container || !active) return;
    const item = active.getBoundingClientRect(), view = container.getBoundingClientRect();
    if (item.top < view.top || item.bottom > view.bottom) container.scrollTop += item.top - view.top - (view.height - item.height) / 2;
  }, [row, filter, tab]);

  return <>
    <div className="spread">
      <Sections names={['Sequences', 'Timing sets']} selected={tab} select={i => i === 1 ? clock(opt.set) : show(i)} label="Macro tools"/>
      <div className="row">
        <button className="btn" onClick={() => bank.show('library')}><FolderOpen/>Macro files</button>
        {bank.device && ed && <button className="btn" onClick={() => bank.show('read')}>Read again</button>}
        <button className="btn" onClick={() => build(true)}>Build sequence</button>
        <button className="btn" onClick={() => inspect(true)}>Check bank</button>
        <MacroClipboard bank={bank} profile={lines?.block} source={bank.name || ed?.workspace || 'Standalone macro bank'} select={n => choose(n)}/>
        <button className="btn" onClick={() => bank.show('group')}><Copy/>Edit range</button>
      </div>
    </div>
    {building && <MacroBuilder bank={bank} profile={lines?.block} close={() => build(false)} done={(first, count) => {
      choose(first); build(false);
      props.actions.notify('Added ' + count + (count === 1 ? ' macro row' : ' linked rows') + ' to the draft.');
    }}/>}
    <div className="bank-bar spread">
      <div className="row"><Toggle label="Enable macros" checked={enabled(block, bank.legacy)} set={v => bank.edit(b => enableBank(b, v, bank.legacy))}/>
        <button className="link" onClick={() => bank.show('format')}>Timing format · {bank.legacy ? 'Legacy' : 'Current'}</button>
        <small>{rows.filter(r => r.used).length} / 118 in use</small></div>
      <small>{bank.device ? bank.different ? 'Draft differs from controller' : 'Matches controller' :
        session.transport || props.connected ? 'Read the device bank before writing.' : 'Offline · save as .mcr'} {bank.dirty && '· Unsaved'}</small>
    </div>
    {bank.error && <Notice kind="warn">{bank.error} <button className="link" onClick={() => bank.warn('')}>Dismiss</button></Notice>}
    {!bank.legacy && !enabled(block) && validMarker(block, true) && <Notice kind="warn">Possible legacy timing format. {hasLegacyMarker(block) ?
      'The first press (370 ms) can also mean an older bank is enabled.' : 'The first press byte could be an older bank’s disabled marker.'}
      {' '}<button className="link" onClick={() => bank.show('format')}>Inspect timing format</button></Notice>}
    {bank.dialog === 'format' && <MacroFormat bank={bank} done={() => clock(0)}/>}
    {tab === 1 ? <Times bank={bank} set={set} select={select} choose={choose}/> :
      <div className="mapping-layout">
        <section className="panel line-browser">
          <div className="line-filters">
            <input aria-label="Find macro" value={query} placeholder="Number or action" onChange={e => find(e.target.value)}/>
            <select aria-label="Show macros" value={filter} onChange={e => narrow(e.target.value)}>
              <option value="all">All 118</option><option value="used">In use</option><option value="edited">Edited</option>
            </select>
          </div>
          <div className="line-list" ref={list}>
            {filtered.map(r => <button key={r.i} aria-label={'Macro ' + (r.i + 1)} aria-pressed={r.i === row}
              className={r.changed ? 'edited' : ''} onClick={() => choose(r.i)}>
              <code>{r.i + 1}</code>
              <span>{r.steps[0]?.label ?? (r.opt.next ? 'Continue' : 'Empty')}
                {r.used && <small>Set {r.opt.set + 1} · {r.steps.length} {r.steps.length === 1 ? 'step' : 'steps'}{r.opt.next ? ' · linked' : ''}</small>}
              </span><i/>
            </button>)}
            {!filtered.length && <div className="empty">No matching macros.</div>}
          </div>
        </section>
        <div className="line-detail">
          <div className="spread"><h2>Macro {row + 1}{rows[row].changed && <span className="pill ok">Edited</span>}</h2>
            <div className="row record-pick">
              <button className="icon-btn" disabled={row === 0} aria-label="Previous macro" onClick={() => choose(row - 1)}><ChevronLeft/></button>
              <Numeric label="Go to macro" value={row + 1} min={1} max={118} set={n => choose(n - 1)}/>
              <button className="icon-btn" disabled={row === 117} aria-label="Next macro" onClick={() => choose(row + 1)}><ChevronRight/></button>
              <button className="btn" disabled={!isUsed(block, row)} onClick={() => bank.edit(b => clearRow(b, row))}><Trash2/>Clear row</button>
            </div>
          </div>
          <div className="macro-strip">
            {columns.map(i => {
              const p = stepInfo(block, row, i, bank.legacy);
              return <button key={i} onClick={() => focus(i)} aria-pressed={col === i} aria-label={'Step ' + (i + 1)}>
                <small>0{i + 1}</small><b>{p.label}</b>
                <small>{p.kind === 'macro' ? 'Call' : p.kind !== 'auto' ? p.duration + ' ms' : '—'}</small>
              </button>;
            })}
          </div>
          <div className="mapping-panels">
            <Point bank={bank} profile={lines?.block} col={col} key={row + '/' + col} choose={choose}/>
            <section className="panel">
              <h3>Playback</h3>
              <label className="field"><span>Timing set</span>
                <select aria-label="Timing set" value={opt.set} onChange={e => bank.edit(b => setOptions(b, row, +e.target.value, opt.next))}>
                  {range(8).map(i => {
                    const t = timing(block, i, bank.legacy);
                    return <option key={i} value={i}>{i + 1} · {t.press} / {t.release} ms</option>;
                  })}
                </select>
              </label>
              <button className="link" onClick={() => clock(opt.set)}>Edit timing set {opt.set + 1} →</button>
              <div className="binary-summary">
                <Toggle label="Continue to next macro" checked={opt.next} disabled={row === 117 && !opt.next}
                  set={v => bank.edit(b => setOptions(b, row, opt.set, v))}/>
                {opt.next && row < 117 && <button className="link" onClick={() => choose(row + 1)}>Macro {row + 2} →</button>}
              </div>
              {lines ? <Assigned ed={lines} row={row}/> :
                <small>Open this bank alongside a profile to assign buttons and check controller interfaces.</small>}
            </section>
          </div>
          <Rehearsal bank={bank} choose={choose}/>
          <div className="binary-summary"><small>Macros and controller profiles are saved separately.</small>
            <button className="link" onClick={() => bank.show('clear')}>Clear bank…</button></div>
        </div>
      </div>}
    <MacroDialogs {...props} col={col}/>
    {audit && <BankCheck bank={bank} profile={lines?.block} close={() => inspect(false)}/>}
  </>;
}

function Point({ bank, profile, col, choose }: { bank: MacroDraft; profile?: Uint8Array; col: number; choose: (n: number) => void }) {
  const { block, row } = bank, p = stepInfo(block, row, col, bank.legacy);
  const at = stepAt(row, col);
  return <section className="panel">
    <h3>Step {col + 1}</h3>
    <select className="full" value={p.kind} aria-label="Step action"
      onChange={e => bank.edit(b => assignStep(b, row, col, e.target.value as Output))}>
      {p.kind === 'unknown' && <option value="unknown">Unknown · preserved</option>}
      {Object.entries(stepLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
    </select>
    {p.kind === 'auto' && <p className="dim">Pick a button, key or other action. Use a delay to leave a pause in the sequence.</p>}
    {p.kind === 'key' && <div className="row"><KeyboardCapture apply={(key, mods) =>
      bank.edit(b => shortcutAt(b, at, key, mods, !profile || extendedKeys(profile)))}/></div>}
    {p.kind === 'system' && <Notice kind="warn">System commands can shut down or restart your computer.</Notice>}
    <Settings ed={bank} fields={stepFields(block, row, col, profile)}/>
    {p.target !== null && p.target >= 0 && p.target < 118 &&
      <button className="link" onClick={() => choose(p.target!)}>Open macro {p.target + 1} →</button>}
    <div className="binary-summary">
      <button className="link" disabled={p.kind === 'auto'} onClick={() => bank.edit(b => assignStep(b, row, col, 'auto'))}>Clear step</button>
      <button className="link" disabled={block[at] === bank.original[at] && block[at + 1] === bank.original[at + 1]}
        onClick={() => bank.edit(b => b.set(bank.original.subarray(at, at + 2), at))}><RotateCcw size={13}/> Restore step</button>
    </div>
  </section>;
}

function Assigned({ ed, row }: { ed: Assignments; row: number }) {
  const [target, pick] = useState<number>();
  const lines = range(128).filter(i => lineMacro(ed.block, i) === row);
  const limit = maxMacro(ed.block);
  return <div className="binary-summary">
    <small>{lines.length ? 'Assigned to logical lines' : 'No assignment in this profile'}</small>
    <div className="row">{lines.map(i => <button key={i} className="link" onClick={() => ed.open(i)}>Line {i + 1}</button>)}
      {row < limit ? <button className="link" onClick={() => pick(0)}>Assign to line…</button> :
        <small>This firmware can assign only macros 1–{limit}.</small>}</div>
    {target !== undefined && <Modal title={'Assign macro ' + (row + 1)} onClose={() => pick(undefined)}>
      <label className="field"><span>Logical button line</span>
        <select aria-label="Logical button line" value={target} onChange={e => pick(+e.target.value)}>
          {range(128).map(i => <option key={i} value={i}>{i + 1} · {ed.name?.(i) || outputName(ed.block, i)}</option>)}
        </select>
      </label>
      <p>Replace <strong>{outputName(ed.block, target)}</strong> on logical line {target + 1} with macro {row + 1}. This changes the profile draft. Write the profile and the macro bank separately.</p>
      <div className="actions">
        <button className="btn" onClick={() => pick(undefined)}>Cancel</button>
        <button className="btn primary" disabled={lines.includes(target)} onClick={() => {
          pick(undefined);
          ed.edit(b => {
            assignOutput(b, target, 'macro');
            fieldsForOutput(b, target)[0].write(b, row + 1);
          }, 'static', undefined, () => ed.open(target));
        }}>Assign in profile</button>
      </div>
    </Modal>}
  </div>;
}

function Rehearsal({ bank, choose }: { bank: MacroDraft; choose: (i: number, col: number) => void }) {
  const { actions, time, stopped } = sequence(bank.block, bank.row, bank.legacy);
  return <section className="panel">
    <div className="spread"><h3><ListOrdered size={17}/> Sequence preview</h3><span className="pill">{time} ms</span></div>
    <small>Estimated single pass. No actions are sent to your computer.</small>
    {stopped && <Notice kind="warn">{stopped}</Notice>}
    <div className="macro-preview">
      {actions.map((item, i) => <button key={i} onClick={() => choose(item.row, item.col)}>
        <code>{item.time} ms</code><span>{item.label}</span>
        <small>#{item.row + 1} · {item.col + 1}</small><ArrowRight size={14}/>
      </button>)}
    </div>
  </section>;
}

function Times({ bank, set, select, choose }: { bank: MacroDraft; set: number; select: (i: number) => void; choose: (i: number) => void }) {
  const data = bank.block;
  const users = macros.filter(i => isUsed(data, i) && macroOptions(data, i).set === set);
  return <>
    <div className="module-list">{range(TIME_SETS).map(i => {
      const t = timing(data, i, bank.legacy);
      return <button key={i} aria-label={'Timing set ' + (i + 1)} aria-pressed={i === set} onClick={() => select(i)}>
        <small>Set {i + 1}</small><b>{t.press} / {t.release}</b><small>milliseconds</small>
      </button>;
    })}</div>
    <div className="settings-grid">
      <section className="panel">
        <h3>Timing set {set + 1}</h3>
        <Settings ed={bank} fields={bank.legacy ? legacyFields(set) : timingFields(set)}/>
        {bank.legacy ?
          <button className="btn" onClick={() => bank.edit(b => setLegacyCode(b, set, 14))}>Reset to 50 / 50 ms</button> :
          <button className="btn" onClick={() => bank.edit(b => b.set([138, 138], 0x3b0 + 2 * set))}>Reset to 100 / 100 ms</button>}
      </section>
      <section className="panel">
        <h3>Shared timing</h3>
        <p>Press for {timing(data, set, bank.legacy).press} ms and release for {timing(data, set, bank.legacy).release} ms. {bank.legacy ? 'Release is part of the repeat interval.' : 'The multiplier applies independently to each value.'}</p>
        <div className="row">
          {users.map(i => <button className="btn" key={i} onClick={() => choose(i)}>Macro {i + 1}</button>)}
          {!users.length && <small>No sequences use this set.</small>}
        </div>
      </section>
    </div>
  </>;
}

function BankCheck({ bank, profile, close }: { bank: MacroDraft; profile?: Uint8Array; close: () => void }) {
  const { errors, warnings } = macroProblems(bank.block, profile, bank.legacy);
  return <Modal title="Check macro bank" onClose={close}>
    <p>Checked 118 sequences for invalid actions, timing values and circular calls. No keys or commands were sent.</p>
    {!profile && <p className="dim">Controller-specific output limits and interfaces need an open profile.</p>}
    {errors.length ? <><h3>Resolve before writing</h3><Issues list={errors}/></> :
      <Notice kind="ok">No blocking errors found in the macro sequences.</Notice>}
    <Issues list={warnings}/>
    <div className="actions"><button className="btn" onClick={close}>Done</button></div>
  </Modal>;
}
