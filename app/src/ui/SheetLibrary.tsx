import { useEffect, useState } from 'react';
import { Download, FileUp, FolderOpen, Plus, Save, Trash2 } from 'lucide-react';
import { bindingFile, needsReview, readBindingFile, SHEET_LIMIT, TITLE_LIMIT, type BindingRow, type Sheet } from '../core/bindings';
import { removeSheet, saveSheet, sheets, type SavedSheet } from '../core/sheetLibrary';
import { download, slug } from '../session';
import { messageOf, Modal, Notice } from './shared';
import type { BindingDraft } from './useBindingDraft';

export function exportSheet(sheet: Sheet) {
  download(slug(sheet.title) + '-bindings.json', bindingFile(sheet), 'application/json');
}

export function SaveSheet({ draft, device, done }: { draft: BindingDraft; device: string; done: (text: string) => void }) {
  const [title, change] = useState(draft.sheet.title);
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  const close = () => draft.show(undefined);
  async function save(copy: boolean) {
    if (busy) return;
    wait(true); warn('');
    try {
      const saved = await saveSheet({ ...draft.sheet, title }, device, copy ? undefined : draft.saved);
      draft.mark(saved); done('Saved “' + saved.sheet.title + '” in Sheets.');
    } catch (err) { warn(messageOf(err)); wait(false); }
  }
  return <Modal title="Save binding sheet" onClose={close} locked={busy}>
    <label className="stack">Sheet name
      <input autoFocus maxLength={TITLE_LIMIT} value={title} placeholder="Game, aircraft or role"
        onChange={e => change(e.target.value)} disabled={busy}/></label>
    <p>Save actions and notes locally. Export a JSON copy to move them to another computer or browser.</p>
    {draft.saved && <p>Update “{draft.saved.sheet.title}” or save a separate copy.</p>}
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="actions">
      <button className="btn" disabled={busy || !title.trim()} onClick={() => {
        try { exportSheet({ ...draft.sheet, title }); warn(''); } catch (err) { warn(messageOf(err)); }
      }}><Download/>Export JSON</button>
      {draft.saved && <button className="btn" disabled={busy || !title.trim()} onClick={() => void save(true)}>Save a copy</button>}
      <button className="btn primary" disabled={busy || !title.trim()} onClick={() => void save(false)}>
        <Save/>{draft.saved ? 'Update sheet' : 'Save locally'}</button>
    </div>
  </Modal>;
}

type Choice = { op: 'open' | 'delete'; file: SavedSheet } | { op: 'import'; sheet: Sheet } | { op: 'new' };

export function SheetLibrary({ draft, rows, opened }: { draft: BindingDraft; rows: BindingRow[]; opened: () => void }) {
  const [list, setList] = useState<SavedSheet[]>();
  const [query, search] = useState('');
  const [choice, choose] = useState<Choice>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  const close = () => draft.show(undefined);
  useEffect(() => {
    let current = true;
    sheets().then(items => { if (current) setList(items); }).catch(e => { if (current) warn(messageOf(e)); });
    return () => { current = false; };
  }, []);
  async function read(file: File) {
    wait(true); warn('');
    try {
      if (file.size > SHEET_LIMIT) throw new Error('Choose a sheet up to 1 MiB.');
      choose({ op: 'import', sheet: readBindingFile(new Uint8Array(await file.arrayBuffer())) });
    } catch (err) { warn(messageOf(err)); }
    finally { wait(false); }
  }
  const selected = choice?.op === 'import' ? choice.sheet : choice?.op === 'open' ? choice.file.sheet : undefined;
  const conflicts = selected && rows.flatMap(row => row.routes).filter(r => needsReview(selected, r)).length;
  const filter = query.trim().toLowerCase();
  const shown = list?.filter(s => (s.sheet.title + ' ' + s.device).toLowerCase().includes(filter));
  async function apply() {
    if (!choice || busy) return;
    if (choice.op === 'delete') {
      wait(true); warn('');
      try {
        await removeSheet(choice.file);
        setList(l => l?.filter(s => s.id !== choice.file.id)); choose(undefined);
      } catch (err) { warn(messageOf(err)); }
      finally { wait(false); }
      return;
    }
    draft.load(selected, choice.op === 'open' ? choice.file : undefined);
    opened();
  }
  return <Modal title="Binding sheets" wide onClose={close} locked={busy}>
    {error && <Notice kind="warn">{error}</Notice>}
    {choice ? <>
      {choice.op === 'delete' ? <p>Delete “{choice.file.sheet.title}” from this library? You cannot undo this.</p> : <>
        {selected ? <>
          <h3>{selected.title}</h3>
          <p>{Object.keys(selected.actions).length} game actions{choice.op === 'open' && ' · ' + choice.file.device}</p>
          {selected.notes && <p className="sheet-notes">{selected.notes}</p>}
          {!!conflicts && <Notice kind="warn">{conflicts} actions need review with the current controller settings.</Notice>}
          {choice.op === 'import' && <p>Imports open as a new sheet. Save to keep a local copy.</p>}
        </> : <p>Start a blank sheet for the current controls?</p>}
        {draft.dirty && <Notice kind="warn">Unsaved changes to the current sheet will be discarded.</Notice>}
      </>}
      <div className="actions"><button className="btn" disabled={busy} onClick={() => { warn(''); choose(undefined); }}>Cancel</button>
        <button className={'btn ' + (choice.op === 'delete' || draft.dirty ? 'risky' : 'primary')}
          disabled={busy} onClick={() => void apply()}>{choice.op === 'delete' ? 'Delete sheet' :
            choice.op === 'new' ? 'Start blank' : choice.op === 'open' ? 'Open sheet' : 'Import sheet'}</button></div>
    </> : <>
      <div className="row sheet-library-tools">
        <input type="search" value={query} onChange={e => search(e.target.value)} placeholder="Search sheets" aria-label="Search sheets"/>
        <button className="btn" disabled={busy} onClick={() => choose({ op: 'new' })}><Plus/>New sheet</button>
        <label className="btn sheet-import"><FileUp/>Import JSON
          <input type="file" accept=".json,application/json" disabled={busy} aria-label="Import binding sheet" onChange={e => {
            const file = e.target.files?.[0]; e.target.value = ''; if (file) void read(file);
          }}/></label>
      </div>
      {shown?.length === 0 && <p className="dim">{filter ? 'No matching sheets.' : 'No saved binding sheets yet.'}</p>}
      {!shown && !error && <p role="status">Loading sheets…</p>}
      {shown?.map(s => <div key={s.id} className="spread sheet-list-row">
        <div><b>{s.sheet.title}</b>{draft.saved?.id === s.id && <span className="pill">Open</span>}
          <p className="dim small">{s.device} · {Object.keys(s.sheet.actions).length} actions · {new Date(s.modified).toLocaleString()}</p></div>
        <div className="row">
          <button className="icon-btn" disabled={busy} title="Export JSON" aria-label={'Export ' + s.sheet.title}
            onClick={() => { try { exportSheet(s.sheet); } catch (e) { warn(messageOf(e)); } }}><Download/></button>
          <button className="icon-btn" disabled={busy || draft.saved?.id === s.id} title={draft.saved?.id === s.id ? 'Open another sheet before deleting this one' : 'Delete'}
            aria-label={'Delete ' + s.sheet.title} onClick={() => choose({ op: 'delete', file: s })}><Trash2/></button>
          <button className="btn" disabled={busy} aria-label={'Open ' + s.sheet.title} onClick={() => choose({ op: 'open', file: s })}>
            <FolderOpen/>Open</button>
        </div>
      </div>)}
    </>}
  </Modal>;
}
