import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileUp, RotateCcw } from 'lucide-react';
import { controlNameFile, loadNames, MAX_CONTROL_NAME, NAME_FILE_LIMIT, nameChanges, readControlNameFile,
  saveNames, type ControlNames as Names } from '../core/controlNames';
import { wiring } from '../core/wiring';
import { download, type Session } from '../session';
import { messageOf, Modal, Notice, Numeric, range, Toggle } from './shared';
import { useLive } from './useLive';

const allLines = range(128).map(i => i + 1);
const empty: Names = new Map();

function Follow({ session, select }: { session: Session; select: (line: number) => void }) {
  const live = useLive(session, 0, 'buttons');
  const event = live?.monitor.lastPress;
  const last = useRef(0);
  useEffect(() => {
    if (!event || last.current === event.n) return;
    last.current = event.n;
    select(event.control);
  }, [event, select]);
  return null;
}

export function ControlNames({ session, block, line, storageKey, storageFailed, close, apply }: {
  session: Session; block: Uint8Array; line: number; storageKey?: string; storageFailed: boolean;
  close: () => void; apply: (names: Names) => void;
}) {
  const base = useMemo(() => wiring(block, session.productId, session.labels, session.layout),
    [block, session.productId, session.labels, session.layout]);
  const [selected, choose] = useState(line);
  const [before, baseline] = useState(session.names ?? empty);
  const [draft, edit] = useState<Names>(before);
  const [text, filter] = useState('');
  const [customOnly, only] = useState(false);
  const [listen, follow] = useState(false);
  const [transfer, preview] = useState<Names>();
  const [replace, overwrite] = useState(false);
  const [question, ask] = useState<'discard' | 'clear' | 'reload'>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  const [stale, conflict] = useState(false);
  const file = useRef<HTMLInputElement>(null), input = useRef<HTMLInputElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const changes = nameChanges(before, draft);
  const proposed = transfer ? replace ? transfer : new Map([...draft, ...transfer]) : undefined;
  const affected = proposed && nameChanges(draft, proposed);
  const query = text.trim().toLowerCase();
  const visible = allLines.filter(n => {
    if (customOnly && !draft.has(n)) return false;
    const known = base.get(n);
    return !query || [n, known?.owner, known?.name, draft.get(n)].join(' ').toLowerCase().includes(query);
  });
  const selectedIndex = visible.indexOf(selected);
  const selectedName = draft.get(selected);
  useEffect(() => {
    if (!changes.length) return;
    const protect = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [!!changes.length]);
  useEffect(() => {
    const row = current.current, list = row?.parentElement;
    if (!row || !list) return;
    const box = list.getBoundingClientRect(), item = row.getBoundingClientRect();
    if (item.top < box.top || item.bottom > box.bottom)
      list.scrollTop += item.top - box.top - (box.height - item.height) / 2;
  }, [selected, selectedIndex, selectedName, transfer, question]);
  const select = (n: number) => {
    choose(n); filter(''); only(false);
    input.current?.focus({ preventScroll: true });
  };
  const editName = (name: string) => {
    const next = new Map(draft);
    if (name) next.set(selected, name); else next.delete(selected);
    edit(next); warn('');
  };
  const read = async (f?: File) => {
    if (!f) return;
    wait(true); warn('');
    try {
      if (f.size > NAME_FILE_LIMIT) throw new Error('Choose a control names file up to 64 KiB.');
      const names = readControlNameFile(new Uint8Array(await f.arrayBuffer()));
      if (!names.size) throw new Error('This file contains no names.');
      overwrite(false); preview(names);
    } catch (e) { warn(messageOf(e)); }
    finally { wait(false); }
  };
  const exportNames = () => {
    try { download('control-names.json', controlNameFile(draft), 'application/json'); warn(''); }
    catch (e) { warn(messageOf(e)); }
  };
  const save = async () => {
    wait(true); warn('');
    try {
      const saved = storageKey ? await saveNames(storageKey, before, draft) : readControlNameFile(controlNameFile(draft));
      apply(saved);
    } catch (e) { warn(messageOf(e)); conflict(!!storageKey); }
    finally { wait(false); }
  };
  const confirm = async () => {
    if (question === 'discard') { close(); return; }
    if (question === 'clear') { edit(empty); only(false); filter(''); }
    if (question === 'reload' && storageKey) {
      wait(true);
      try {
        const latest = await loadNames(storageKey);
        baseline(latest); edit(latest); conflict(false); warn('');
      } catch (e) { warn(messageOf(e)); }
      finally { wait(false); }
    }
    ask(undefined);
  };
  const cancel = () => {
    if (busy) return;
    if (question) ask(undefined);
    else if (transfer) preview(undefined);
    else if (changes.length) ask('discard');
    else close();
  };
  const detected = base.get(selected);
  return <Modal title="Control names" onClose={cancel} locked={busy} wide>
    {error && <Notice kind="warn">{error}</Notice>}
    {question ? <>
      <p>{question === 'discard' ? 'Discard your unsaved control names?' : question === 'clear'
        ? 'Remove all local names from the draft? You can still cancel before saving.'
        : 'Replace the current draft with the latest saved names? Export the draft first to keep a copy.'}</p>
      <div className="actions">
        <button className="btn" disabled={busy} onClick={cancel}>Keep editing</button>
        <button className="btn risky" disabled={busy} onClick={confirm}>
          {question === 'discard' ? 'Discard names' : question === 'clear' ? 'Clear draft' : 'Reload saved names'}
        </button>
      </div>
    </> : proposed && affected ? <>
      <p>Import by physical line number. Check the wiring on this controller first.</p>
      <Toggle label="Replace the whole list" checked={replace} set={overwrite}/>
      <small>{affected.length} changes · {proposed.size} names after import</small>
      {!!affected.length && <div className="name-preview table-scroll">
        <table className="lines"><thead><tr><th>Line</th><th>Current</th><th>After import</th></tr></thead>
          <tbody>{affected.map(n => <tr key={n}><td>{n}</td><td>{draft.get(n) ?? 'Default'}</td>
            <td>{proposed.get(n) ?? 'Default'}</td></tr>)}</tbody>
        </table>
      </div>}
      <div className="actions"><button className="btn" onClick={cancel}>Back</button>
        <button className="btn primary" disabled={!affected.length} onClick={() => {
          edit(proposed); preview(undefined); choose(affected[0]); filter(''); only(false);
        }}>Apply to draft</button>
      </div>
    </> : <>
      <p>{storageKey ? 'Names are saved on this computer for this controller across profiles.' :
        'Names stay in this workspace. Export them to keep a copy.'} They appear in maps and reports. Profile files and controller settings stay unchanged.</p>
      {storageFailed && <Notice kind="warn">Local storage is unavailable. Previously saved names could not be loaded.</Notice>}
      {listen && !busy && <Follow session={session} select={select}/>}
      <div className="name-tools">
        <input aria-label="Search control names" type="search" placeholder="Find a line or control" value={text} onChange={e => filter(e.target.value)}/>
        <Toggle label={'Custom only (' + draft.size + ')'} checked={customOnly} set={only}/>
      </div>
      <div className="name-grid">
        <div role="group" aria-label="Physical lines" className="name-lines">
          {visible.map(n => <button key={n} ref={n === selected ? current : null} aria-pressed={n === selected}
            onClick={() => choose(n)}><code>{n}</code><span>{draft.get(n) || base.get(n)?.name || 'Unnamed'}
            {draft.has(n) && <small>{base.get(n)?.name ?? 'Local name'}</small>}</span></button>)}
          {!visible.length && <p>No matching controls.</p>}
        </div>
        <div className="name-form">
          <div className="row">
            <button className="icon-btn" aria-label="Previous contact" disabled={selected === 1} onClick={() => select(selected - 1)}><ChevronLeft/></button>
            <Numeric label="Physical line" min={1} max={128} value={selected} set={n => { choose(n); filter(''); only(false); }}/>
            <button className="icon-btn" aria-label="Next contact" disabled={selected === 128} onClick={() => select(selected + 1)}><ChevronRight/></button>
          </div>
          <small>{detected ? detected.owner + ' · ' + detected.name : 'No detected name'}</small>
          <label>Local name<input ref={input} type="text" maxLength={MAX_CONTROL_NAME} value={selectedName ?? ''}
            onChange={e => editName(e.target.value)} placeholder="Use default" onKeyDown={e => {
              if (e.key === 'Enter' && selected < 128 && !e.nativeEvent.isComposing) { e.preventDefault(); select(selected + 1); }
            }}/></label>
          <small>Press Enter to name the next line.</small>
          <button className="link" disabled={!draft.has(selected)} onClick={() => editName('')}>Use default name</button>
          {session.transport && <Toggle label="Select by pressing a control" checked={listen} set={follow}/>}
        </div>
      </div>
      <div className="row">
        <input type="file" ref={file} hidden accept=".json" aria-label="Control names file" onChange={e => {
          const selected = e.target.files?.[0]; e.target.value = ''; void read(selected);
        }}/>
        <button className="btn" disabled={busy} onClick={() => file.current?.click()}><FileUp/>Import names</button>
        <button className="btn" disabled={busy || !draft.size} onClick={exportNames}><Download/>Export names</button>
        <button className="btn" disabled={busy || !draft.size} onClick={() => ask('clear')}>Clear all</button>
        {stale && <button className="btn" onClick={() => ask('reload')}><RotateCcw/>Reload names</button>}
      </div>
      <div className="actions name-actions">
        <small>{changes.length} {changes.length === 1 ? 'change' : 'changes'}</small>
        <button className="btn" disabled={busy} onClick={cancel}>Cancel</button>
        <button className="btn primary" disabled={busy || (!changes.length && !nameChanges(session.names ?? empty, draft).length)}
          onClick={save}>{storageKey ? 'Save names' : 'Apply names'}</button>
      </div>
    </>}
  </Modal>;
}
