import { useId, useMemo, useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import { ACTION_LIMIT, type BindingRow, type Sheet } from '../core/bindings';
import { addDcsActions, dcsTargets, matchDcsActions, suggestedDcs, type DcsChoice, type DcsMatch } from '../core/dcsBindings';
import { DCS_LIMIT, readDcsDiff } from '../core/dcsDiff';
import { messageOf, Modal, Notice, Toggle } from './shared';

type Preview = { revision: number; matches: DcsMatch[]; index: ReturnType<typeof dcsTargets>; sheet: Sheet; snapshot: Uint8Array };
type Applied = (sheet: Sheet) => void;
type Choices = Map<DcsMatch, DcsChoice>;
const PAGE = 18;

export default function DcsImport({ rows, block, sheet, done, close }: {
  rows: BindingRow[]; block: Uint8Array; sheet: Sheet; done: Applied; close: () => void;
}) {
  const revision = useRef(0);
  const [preview, show] = useState<Preview>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  async function read(file: File) {
    show(undefined); warn(''); wait(true);
    try {
      if (file.size > DCS_LIMIT) throw new Error('Choose one DCS .diff.lua file up to 1 MiB.');
      const actions = readDcsDiff(new Uint8Array(await file.arrayBuffer()));
      const index = dcsTargets(block, rows);
      show({ revision: ++revision.current, index, matches: matchDcsActions(index, sheet, actions), sheet, snapshot: block.slice() });
    } catch (e) { warn(messageOf(e)); }
    finally { wait(false); }
  }
  const stale = preview && (sheet !== preview.sheet || block.length !== preview.snapshot.length ||
    block.some((value, i) => value !== preview.snapshot[i]));
  return <Modal wide title="Import DCS bindings" onClose={close} locked={busy}>
    <div className="spread dcs-file">
      <label className="btn sheet-import"><FileUp/>{preview ? 'Choose another file' : 'Open .diff.lua'}
        <input type="file" aria-label="DCS joystick profile" accept=".lua" disabled={busy} onChange={e => {
          const [file] = e.target.files ?? [];
          e.target.value = '';
          if (file) void read(file);
        }}/>
      </label>
      <span className="small dim">Local file · sheet labels only</span>
    </div>
    {error && <Notice kind="warn">{error}</Notice>}
    {stale ? <Notice kind="warn">The profile or sheet changed. Open the DCS file again to compare the current outputs.</Notice>
      : preview ? <Review key={preview.revision} preview={preview} done={done} close={close}/> :
        <><p>In DCS World, save the controller column for one aircraft. Open the joystick file for the controller in this workspace.</p>
          <p>The file lists changes to game defaults. Unchanged bindings are missing. Unleashed reads the data without running Lua. It leaves DCS, controller settings and axis filters alone.</p></>}
  </Modal>;
}

function Review({ preview, done, close }: { preview: Preview; done: Applied; close: () => void }) {
  const { matches, index, sheet } = preview;
  const [choices, set] = useState(() => suggestedDcs(matches));
  const [filter, select] = useState('bindings');
  const [query, search] = useState('');
  const [page, go] = useState(0);
  const [editing, edit] = useState<DcsMatch>();
  const [error, warn] = useState('');
  const removed = useMemo(() => matches.filter(m => m.action.change === 'removed').length, [matches]);
  const shown = useMemo(() => {
    const find = query.trim().toLowerCase();
    const labels = new Set(find ? index.all.filter(t => t.label.toLowerCase().includes(find)) : []);
    return matches.filter(item => {
      const { action, reason } = item;
      if (filter === 'selected') return choices.has(item) && contains(item, find, choices, labels);
      if (action.change === 'removed' ? filter !== 'removed' : filter === 'removed') return false;
      if (filter === 'review' && (!reason || choices.has(item))) return false;
      return contains(item, find, choices, labels);
    });
  }, [matches, query, filter, choices, index]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const current = Math.min(pages - 1, page);
  const taken = new Set([...choices.values()].map(v => v.target.route.key));
  const change = (item: DcsMatch, choice?: DcsChoice) => {
    const next = new Map(choices);
    if (choice) next.set(item, choice);
    else next.delete(item);
    set(next); edit(undefined); warn('');
  };
  if (editing) return <Placement item={editing} preview={preview} choices={choices}
    cancel={() => edit(undefined)} place={choice => change(editing, choice)}/>;
  return <>
    <div className="dcs-summary">
      <strong>{matches.length - removed} added or changed · {removed} removed</strong>
      <p className="small dim">Check these changes against the aircraft in DCS. Unchanged defaults are absent. Axis filters stay in the game. DCS modifiers are part of the label.</p>
      {index.multiple && <Notice kind="warn">Extra virtual controllers can renumber inputs. Confirm each output in the game before placing it.</Notice>}
    </div>
    <div className="row dcs-search">
      <input type="search" value={query} aria-label="Find DCS action" placeholder="Action, output or command" onChange={e => {
        search(e.target.value); go(0);
      }}/>
      <select value={filter} aria-label="DCS actions" onChange={e => { select(e.target.value); go(0); }}>
        <option value="bindings">Added or changed</option>
        <option value="review">Needs a choice</option>
        <option value="selected">Selected</option>
        <option value="removed">Removed in DCS</option>
      </select>
    </div>
    {filter === 'removed' && <p>Removed defaults are shown for reference. No sheet labels will be deleted.</p>}
    {filter === 'bindings' && <div className="spread">
      <span className="dim small">Only unique matches on empty lines start selected.</span>
      <button className="link" onClick={() => { set(suggestedDcs(matches)); warn(''); }}>Reset all choices</button>
    </div>}
    {pages > 1 && <div className="spread">
      <button className="btn" disabled={!current} onClick={() => go(current - 1)}>Previous</button>
      <span>{current + 1} of {pages} · {shown.length} matches</span>
      <button className="btn" disabled={current === pages - 1} onClick={() => go(current + 1)}>Next</button>
    </div>}
    <div className="dcs-list" key={filter + current}>
      {!shown.length && <p className="dim">No matching changes.</p>}
      {shown.slice(current * PAGE, (current + 1) * PAGE).map(item => {
        const { action, targets, reason } = item;
        const choice = choices.get(item);
        const target = choice?.target ?? (targets.length === 1 ? targets[0] : undefined);
        const canSelect = !reason && target && !taken.has(target.route.key);
        const old = target && sheet.actions[target.route.key];
        return <div className="dcs-row" key={matches.indexOf(item)}>
          <div>
            <b>{item.text}</b>
            <div className="small dim">{action.key} · {action.change}{action.filter && ' · axis filter'}</div>
          </div>
          {action.change !== 'removed' && <>
            <div className="small">
              {target && <div>{target.label}</div>}
              {choice && choice.text !== item.text && <div>Label · {choice.text}</div>}
              {old && <div>{choice ? 'Replaces' : 'Existing note'} · {old.action}</div>}
              {!choice && <span className="dim">{old ? '' : reason || (!canSelect && 'Output already selected')}</span>}
            </div>
            <div className="row">
              {(canSelect || choice) && <input type="checkbox" aria-label={'Include ' + item.text} checked={!!choice}
                onChange={e => change(item, e.target.checked ? { target: target!, text: item.text } : undefined)}/>}
              <button className="link" onClick={() => edit(item)} aria-label={'Place ' + item.text}>{choice ? 'Edit' : 'Place'}</button>
            </div>
          </>}
        </div>;
      })}
    </div>
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="actions sheet-transfer-actions">
      <strong>{choices.size} selected in all</strong>
      <button className="btn" onClick={() => set(new Map())} disabled={!choices.size}>Clear all</button>
      <button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!choices.size} onClick={() => {
        try { done(addDcsActions(sheet, choices)); } catch (e) { warn(messageOf(e)); }
      }}>Apply to sheet</button>
    </div>
  </>;
}

function contains(item: DcsMatch, find: string, choices: Choices, labels: Set<DcsChoice['target']>) {
  if (!find) return true;
  const placed = choices.get(item);
  return [item.text, item.action.id, item.action.key, placed?.text, placed?.target.label].some(s => s?.toLowerCase().includes(find)) ||
    item.targets.some(t => labels.has(t));
}

function Placement({ item, preview, choices, cancel, place }: {
  item: DcsMatch; preview: Preview; choices: Choices; cancel: () => void; place: (choice: DcsChoice) => void;
}) {
  const { sheet, index } = preview;
  const lengthId = useId();
  const own = choices.get(item), first = item.targets.length === 1 ? item.targets[0] : undefined;
  const [key, pick] = useState(own?.target.route.key ?? first?.route.key ?? '');
  const [text, label] = useState(own?.text ?? item.text);
  const [replace, confirm] = useState(false);
  const target = index.all.find(t => t.route.key === key);
  const old = sheet.actions[key];
  const taken = new Set([...choices].filter(([m]) => m !== item).map(([, c]) => c.target.route.key));
  const options = (list: typeof item.targets) => list.map(t =>
    <option key={t.route.key} value={t.route.key} disabled={taken.has(t.route.key)}>
      {t.label}{taken.has(t.route.key) ? ' · already selected' : sheet.actions[t.route.key] ? ' · has a note' : ''}
    </option>);
  return <div className="dcs-place">
    <button className="link" onClick={cancel}>Back to DCS actions</button>
    <div><h3>{item.text}</h3><p className="dim small">{item.action.key} · {item.action.id}</p></div>
    {item.action.modifiers.length > 0 && <Notice>DCS uses a game modifier here. Choose a VKB Shift layer only if it actually sends this output.</Notice>}
    <label className="stack">Sheet control
      <select value={key} onChange={e => { pick(e.target.value); confirm(false); }}>
        <option value="">Choose a control</option>
        {!!item.targets.length && <optgroup label="Matching outputs">{options(item.targets)}</optgroup>}
        <optgroup label="Other controls">{options(index.all.filter(t => t.axis === item.action.axis && !item.targets.includes(t)))}</optgroup>
      </select>
    </label>
    {target && <p>{target.label}</p>}
    {target && !item.targets.includes(target) && <Notice kind="warn">No direct match. Verify this assignment in the game.</Notice>}
    <div className="stack">
      <label className="stack">Sheet action
        <input aria-describedby={lengthId} value={text} onChange={e => label(e.target.value)}/>
      </label>
      <small className="dim" id={lengthId}>{text.length} / {ACTION_LIMIT} characters</small>
    </div>
    {old && <Toggle label={'Replace the existing note “' + old.action + '”'} checked={replace} set={confirm}/>}
    {taken.has(key) && <Notice kind="warn">This control is selected for another action. Clear that selection first or choose a different control.</Notice>}
    <div className="actions">
      <button className="btn" onClick={cancel}>Cancel</button>
      <button className="btn primary" disabled={!target || !text.trim() || text.length > ACTION_LIMIT || !!old && !replace || taken.has(key)}
        onClick={() => target && place({ target, text: text.trim(), replace })}>Use this label</button>
    </div>
  </div>;
}
