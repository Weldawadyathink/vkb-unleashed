import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BookMarked, Download, Save, Trash2 } from 'lucide-react';
import { formatFirmware, profileBaseName, typeId } from '../core/block';
import { importLibrary } from '../core/library';
import type { LibraryDrop } from '../core/dropped';
import type { NgRead } from '../core/v20Usb';
import type { NgPair } from '../core/v20';
import { readNgArchive, type NgArchive } from '../core/v20Archive';
import { backupNg, listNg, ngExtension, openNg, removeNg, saveNg, type NgEntry } from '../core/v20Library';
import { download, slug } from '../session';
import { messageOf, Modal, Notice } from './shared';

const TransferV20 = lazy(() => import('./V20Transfer'));

function identical(item: NgEntry, data: Uint8Array) {
  try {
    const saved = openNg(item).data;
    return saved.length === data.length && data.every((value, i) => value === saved[i]);
  } catch { return false; }
}

function exportNg(item: NgEntry) {
  openNg(item);
  const base = slug(profileBaseName(item.name, true));
  const suffix = item.slot === undefined ? '' : '-backup-' + new Date(item.created).toISOString().slice(0, 19).replace(/[T:]/g, '-');
  download(base + '-v20' + suffix + ngExtension(item), item.file);
}

export function SaveV20({ pair, saved, source }: { pair: NgPair; saved: () => void; source?: NgRead }) {
  const [active, show] = useState(false);
  const [stored, note] = useState<Uint8Array>();
  const [name, change] = useState('');
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  return <>
    <button className="btn" onClick={() => {
      change(profileBaseName(pair.name, true).slice(0, 120)); warn(''); show(true);
    }}><Save/>Save to library</button>
    {stored === pair.data && <small role="status">Saved locally</small>}
    {active && <Modal title="Save V20 profile" onClose={() => show(false)} locked={busy}>
      <form onSubmit={async event => {
        event.preventDefault();
        if (busy) return;
        wait(true); warn('');
        try { await saveNg({ ...pair, name }, source); note(pair.data); saved(); show(false); }
        catch (e) { warn(messageOf(e)); }
        finally { wait(false); }
      }}>
        <label className="stack">Profile name<input type="text" autoFocus required value={name} maxLength={120}
          onChange={e => change(e.target.value)}/></label>
        <p>Save a new {pair.header ? '.cfg' : '.bin'} copy in the local V20 library. Opening it later creates an offline draft.</p>
        {error && <Notice kind="warn">{error}</Notice>}
        <div className="actions">
          <button type="button" className="btn" disabled={busy} onClick={() => show(false)}>Cancel</button>
          <button className="btn primary" disabled={busy || !name.trim()}>Save copy</button>
        </div>
      </form>
    </Modal>}
  </>;
}

export function V20Library({ load, compare, disabled }: {
  load: (pair: NgPair, entry: NgEntry) => void; compare?: boolean; disabled?: boolean;
}) {
  const [active, show] = useState(false);
  return <>
    <button className="btn" disabled={disabled} onClick={() => show(true)}>
      <BookMarked/>{compare ? 'Compare saved copy' : 'V20 library'}
    </button>
    {active && <V20Copies close={() => show(false)} load={load} compare={compare}/>}
  </>;
}

export function V20Copies({ close, load, compare, initial }: { initial?: LibraryDrop; close: () => void; load: (pair: NgPair, entry: NgEntry) => void; compare?: boolean }) {
  const [items, list] = useState<NgEntry[]>();
  const picker = useRef<HTMLInputElement>(null);
  const [archive, review] = useState<NgArchive>();
  const [input, consume] = useState(initial?.mode === 'backup' ? undefined : initial);
  const [transfer, moving] = useState(!!input);
  const [bankResult, bankNote] = useState('');
  const [result, note] = useState('');
  const [search, change] = useState('');
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const [limit, more] = useState(40);
  useEffect(() => {
    let current = true;
    void listNg().then(entries => {
      if (!current) return;
      list(entries);
      if (initial?.mode === 'backup') void inspect(initial.file);
    }).catch(e => { if (current) warn(messageOf(e)); });
    return () => { current = false; };
  }, []);
  async function inspect(file: File) {
    wait(true); warn(''); note(''); bankNote('');
    try { review(await readNgArchive(file)); }
    catch (e) { warn(messageOf(e)); }
    finally { wait(false); }
  }
  const checked = (fn: () => void) => {
    warn('');
    try { fn(); } catch (e) { warn(messageOf(e)); }
  };
  const incoming = archive?.copies.filter(({ slot, data }) => !items?.some(item => item.slot === slot &&
    item.version === archive.version && !item.mark && identical(item, data))) ?? [];
  async function importBank() {
    if (!archive?.macros || busy || bankResult) return;
    wait(true); warn('');
    try {
      const { created, macros } = archive;
      const date = new Date(created).toISOString().slice(0, 16).replace('T', ' ');
      const { added } = await importLibrary([{ type: 'macro', device: 'V20', name: 'V20 macros · ' + date + ' UTC',
        description: '', created, updated: created, file: macros, backup: false }]);
      bankNote(added ? 'Saved to Macro files.' : 'Already in Macro files.');
    } catch (e) { warn(messageOf(e)); }
    finally { wait(false); }
  }
  async function importCopies() {
    if (!archive || busy || !incoming.length) return;
    wait(true); warn('');
    try {
      const date = new Date(archive.created).toISOString().slice(0, 16).replace('T', ' ');
      await backupNg('Imported V20 · ' + date + ' UTC', archive.version, incoming);
      list(await listNg());
      note('Imported offline slots ' + incoming.map(c => c.slot).join(', ') + '.');
      review(undefined); change(''); more(40);
    } catch (e) { warn(messageOf(e)); }
    finally { wait(false); }
  }
  if (transfer && items) return <Modal title="Transfer V20 library" wide onClose={close} locked={busy}>
    <Suspense fallback={<p>Opening library transfer…</p>}>
      <TransferV20 initial={input} items={items} busy={busy} lock={wait} back={result => {
        consume(undefined); moving(false);
        if (!result) return;
        wait(true); warn(''); note(result); change(''); more(40);
        void listNg().then(list).catch(e => warn(messageOf(e))).finally(() => wait(false));
      }}/>
    </Suspense>
  </Modal>;
  if (archive) return <Modal title="Review V20 backup" wide onClose={() => { review(undefined); warn(''); }} locked={busy}>
    <p>{new Date(archive.created).toLocaleString()} · USB firmware {formatFirmware(archive.version)} · Controller type 0x{typeId(archive.copies[0].data).toString(16)}</p>
    <p>These raw copies stay offline and can be compared with a device draft. Importing adds new copies to this library and keeps existing entries.</p>
    <div className="table-scroll"><table className="lines">
      <thead><tr><th>Slot</th><th>File</th><th>Import</th></tr></thead>
      <tbody>{archive.copies.map(c => <tr key={c.slot}><td>{c.slot}</td><td>slot-{c.slot}.bin</td>
        <td>{incoming.includes(c) ? 'New copy' : 'Already imported'}</td></tr>)}</tbody>
    </table></div>
    {archive.macros && <>
      <h3>Shared macro bank</h3>
      <p>Save macros.mcr separately before importing slots. Review its actions in the macro editor before using it on a controller.</p>
      <div className="row">
        <button className="btn" disabled={busy || !!bankResult} onClick={importBank}><Save/>Save macro bank</button>
        <button className="btn" disabled={busy} onClick={() => download('v20-macros.mcr', archive.macros!)}><Download/>Export .mcr</button>
        {bankResult && <small role="status">{bankResult}</small>}
      </div>
    </>}
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="actions">
      <button className="btn" disabled={busy} onClick={() => { review(undefined); warn(''); }}>Cancel</button>
      <button className="btn primary" disabled={busy || !incoming.length} onClick={importCopies}>Import offline copies ({incoming.length})</button>
    </div>
  </Modal>;
  const matches = items?.filter(item => (item.name + (item.demo ? ' demo' : item.slot === undefined ? ' profile' : ' backup'))
    .toLowerCase().includes(search.trim().toLowerCase()));
  return <Modal title="V20 library" wide onClose={close} locked={busy}>
    <p>These copies are local to this {window.unleashed ? 'app' : 'browser'}. Export important copies to disk before clearing local data.
      {compare ? ' Comparing keeps your draft intact.' : ' All copies open offline.'}</p>
    <div className="row">
      {!compare && <button className="btn" disabled={busy || !items} onClick={() => {
        note(''); warn(''); moving(true);
      }}>Transfer V20 library</button>}
      <button className="btn" disabled={busy || !items} onClick={() => picker.current?.click()}>Open V20 backup ZIP</button>
      <input hidden ref={picker} type="file" accept=".zip" aria-label="Choose V20 backup ZIP" onChange={async e => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (!file || busy || !items) return;
        await inspect(file);
      }}/>
      {result && <small role="status">{result}</small>}
    </div>
    <input className="search" type="search" aria-label="Find V20 copies" placeholder="Search by name, profile or backup"
      value={search} onChange={e => { change(e.target.value); more(40); }}/>
    {error && <Notice kind="warn">{error}</Notice>}
    {!matches ? !error && <p>Reading copies…</p> : !matches.length ? <p>{search ? 'No matching copies.' : 'No V20 copies saved yet.'}</p>
      : matches.slice(0, limit).map(item => <article className="profile-item" key={item.id}>
        <div><b>{item.name}</b><small>{item.demo ? 'Demo' : item.slot === undefined ? 'Profile' : 'Backup · ' + formatFirmware(item.version!)}
          {' · '}{ngExtension(item)} · {new Date(item.created).toLocaleString()}</small></div>
        <div className="row">
          <button className="icon-btn" title="Export" aria-label={'Export ' + item.name} disabled={busy}
            onClick={() => checked(() => exportNg(item))}><Download/></button>
          <button className="icon-btn" title="Delete" aria-label={'Delete ' + item.name} disabled={busy} onClick={async () => {
            if (!confirm('Permanently delete “' + item.name + '” from the V20 library?')) return;
            wait(true); warn('');
            try { await removeNg(item.id); list(await listNg()); }
            catch (e) { warn(messageOf(e)); }
            finally { wait(false); }
          }}><Trash2/></button>
          <button className="btn" disabled={busy} onClick={() => checked(() => { const value = openNg(item); close(); load(value, item); })}>
            {compare ? 'Compare' : 'Open'}
          </button>
        </div>
      </article>)}
    {matches && matches.length > limit && <button className="btn" onClick={() => more(limit + 40)}>Show more copies</button>}
  </Modal>;
}
