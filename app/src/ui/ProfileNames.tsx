import { useMemo, useRef, useState } from 'react';
import { Download, FileUp, List, Save } from 'lucide-react';
import type { Editor } from '../App';
import { iniEncodings, type IniEncoding } from '../core/iniText';
import { checkedName, decodeProfileNames, MAX_PROFILE_NAME, mergeProfileNames, profileNameFile,
  PROFILE_NAMES_LIMIT, type ProfileNames } from '../core/profileNames';
import { download } from '../session';
import { messageOf, Modal, Notice, NumberField, Toggle } from './shared';
import { saveProfileNames, useProfileNames } from './useProfileNames';

export function ProfileLabel({ ed }: { ed: Editor }) {
  const [open, show] = useState(false);
  const { names } = useProfileNames();
  const id = ed.block[0x1b], label = names.get(id);
  return <>
    <div className="spread profile-name-summary">
      <span>ID {id} · {label || 'No local name'}</span>
      <button className="btn" onClick={() => show(true)}><List/>Profile names</button>
    </div>
    {open && <ManageNames current={id} close={() => show(false)} use={value => {
      ed.edit(b => { b[0x1b] = value; }, 'static');
      show(false);
    }}/>}
  </>;
}

function ManageNames({ current, close, use }: { current: number; close: () => void; use: (id: number) => void }) {
  const { names, error } = useProfileNames();
  const [id, select] = useState(current);
  const [edit, type] = useState<{ id: number; base?: string; text: string }>();
  const [query, filter] = useState('');
  const [file, open] = useState<Uint8Array>();
  const [encoding, decode] = useState<IniEncoding>('auto');
  const [approved, approve] = useState<ProfileNames>();
  const replace = approved === names;
  const overwrite = (enabled: boolean) => approve(enabled ? names : undefined);
  const [note, inform] = useState('');
  const [warning, warn] = useState('');
  const [busy, lock] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const text = edit?.id === id ? edit.text : names.get(id) ?? '';
  const conflict = edit?.id === id && names.get(id) !== edit.base;
  const rows = [...names].sort(([a], [b]) => a - b)
    .filter(([n, label]) => (n + ' ' + label).toLowerCase().includes(query.trim().toLowerCase()));
  const preview = useMemo(() => {
    if (!file) return;
    try {
      const parsed = decodeProfileNames(file, encoding);
      return { parsed, ...mergeProfileNames(names, parsed, replace) };
    } catch (e) { return { parsed: undefined, problem: messageOf(e) }; }
  }, [file, names, encoding, replace]);

  function pick(n: number) {
    select(n); type(undefined); warn(''); inform('');
  }
  async function store(draft: ProfileNames, message: string) {
    lock(true); warn(''); inform('');
    try {
      await saveProfileNames(names, draft);
      type(undefined); open(undefined); inform(message);
    } catch (e) { warn(messageOf(e)); }
    finally { lock(false); }
  }
  function update(remove = false) {
    const draft = new Map(names);
    try {
      if (remove) draft.delete(id);
      else draft.set(id, checkedName(id, text));
    } catch (e) { warn(messageOf(e)); return; }
    void store(draft, (remove ? 'Removed the local name for ID ' : 'Saved the local name for ID ') + id + '.');
  }
  const blocked = busy || !!error;
  return <Modal wide title="Profile names" onClose={close} locked={busy}>
    <p>Names are shared across controllers in this {window.unleashed ? 'app' : 'browser'}. Only the numeric ID is part of a controller profile.</p>
    {error && <Notice kind="warn">{error}</Notice>}
    {warning && <Notice kind="warn">{warning}</Notice>}
    {note && <Notice kind="ok">{note}</Notice>}
    {file ? <>
      <h3>Review imported names</h3>
      <label className="stack"><span>File encoding</span>
        <select aria-label="File encoding" disabled={busy} value={encoding} onChange={e => { decode(e.target.value as IniEncoding); overwrite(false); }}>
          {Object.entries(iniEncodings).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      {preview?.problem && <Notice kind="warn">{preview.problem}</Notice>}
      {preview?.parsed && <>
        <p>{preview.added} new · {preview.conflicts.length} conflicting · {preview.parsed.size - preview.added - preview.conflicts.length} unchanged</p>
        {preview.conflicts.length > 0 && <Toggle label="Replace conflicting local names" checked={replace} set={overwrite} disabled={busy}/>}
        <div className="profile-name-list">
          {[...preview.parsed].sort(([a], [b]) => a - b).map(([n, name]) => <div key={n}>
            <strong>ID {n}</strong>
            <span>{name}{names.has(n) && names.get(n) !== name && <small>{replace ? 'Replacing' : 'Keeping'} · {names.get(n)}</small>}</span>
          </div>)}
        </div>
      </>}
      <div className="actions">
        <button className="btn" disabled={busy} onClick={() => { open(undefined); warn(''); }}>Cancel</button>
        {preview?.parsed && <button className="btn primary" disabled={blocked || !preview.changes}
          onClick={() => void store(preview.next, 'Imported ' + preview.changes + (preview.changes === 1 ? ' name.' : ' names.'))}>Import names</button>}
      </div>
    </> : <>
      <div className="row">
        <input hidden type="file" ref={input} accept=".ini" aria-label="Choose profile name INI" onChange={async e => {
          const selected = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (!selected) return;
          lock(true); warn(''); inform('');
          try {
            if (selected.size > PROFILE_NAMES_LIMIT) throw new Error('Choose a profile name INI file up to 256 KiB.');
            decode('auto'); overwrite(false); open(new Uint8Array(await selected.arrayBuffer()));
          } catch (e) { warn(messageOf(e)); }
          finally { lock(false); }
        }}/>
        <button className="btn" disabled={busy} onClick={() => input.current?.click()}><FileUp/>Open names INI</button>
        <button className="btn" disabled={busy || !names.size} onClick={() =>
          download('VKB-ProfileID.ini', profileNameFile(names), 'application/octet-stream')}><Download/>Export VKB-ProfileID.ini</button>
      </div>
      <small>Reads VKB-ProfileID.ini, zconfig.ini and zconfig_GNX_profiles.ini. Other settings are ignored.</small>
      <h3>Local name</h3>
      <NumberField label="Name for ID" min={0} max={255} value={id} set={pick} disabled={busy}/>
      <label className="field"><span>Local profile name</span>
        <input maxLength={MAX_PROFILE_NAME} value={text} disabled={blocked} onChange={e => {
          type({ id, text: e.target.value, base: edit?.id === id ? edit.base : names.get(id) });
          inform(''); warn('');
        }}/>
      </label>
      {conflict && <Notice kind="warn">This name changed in another window. <button className="link" onClick={() => pick(id)}>Reload name</button></Notice>}
      <div className="row">
        <button className="btn" disabled={blocked || conflict || !text.trim() || text.trim() === names.get(id)}
          onClick={() => update()}><Save/>Save name</button>
        {names.has(id) && <button className="btn" disabled={blocked || conflict} onClick={() => update(true)}>Remove name</button>}
      </div>
      {!!names.size && <>
        <label className="stack">Find saved names<input type="search" value={query} onChange={e => filter(e.target.value)}/></label>
        <div className="profile-name-list">{rows.map(([n, name]) =>
          <button disabled={busy} key={n} onClick={() => pick(n)} aria-pressed={id === n}><strong>ID {n}</strong><span>{name}</span></button>)}
          {!rows.length && <p className="dim">No matching names.</p>}
        </div>
      </>}
      <div className="actions">
        <span className="dim">Current profile · ID {current}</span>
        <button className="btn" onClick={close} disabled={busy}>Done</button>
        {id !== current && <button className="btn primary" disabled={busy} onClick={() => use(id)}>Use ID {id} in draft</button>}
      </div>
    </>}
  </Modal>;
}
