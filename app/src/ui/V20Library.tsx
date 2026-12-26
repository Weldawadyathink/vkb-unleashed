import { useEffect, useState } from 'react';
import { BookMarked, Download, Save, Trash2 } from 'lucide-react';
import { formatFirmware } from '../core/block';
import type { NgRead } from '../core/v20Usb';
import type { NgPair } from '../core/v20';
import { listNg, ngExtension, openNg, removeNg, saveNg, type NgEntry } from '../core/v20Library';
import { download, slug } from '../session';
import { messageOf, Modal, Notice } from './shared';

function exportNg(item: NgEntry) {
  openNg(item);
  const base = slug(item.name.replace(/(?:-v20)?\.(cfg|bin)$/i, ''));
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
      change(pair.name.replace(/(?:-v20)?\.(bin|cfg)$/i, '').slice(0, 120)); warn(''); show(true);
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
    {active && <Copies close={() => show(false)} load={load} compare={compare}/>}
  </>;
}

function Copies({ close, load, compare }: { close: () => void; load: (pair: NgPair, entry: NgEntry) => void; compare?: boolean }) {
  const [items, list] = useState<NgEntry[]>();
  const [search, change] = useState('');
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const [limit, more] = useState(40);
  useEffect(() => {
    let current = true;
    void listNg().then(entries => { if (current) list(entries); }).catch(e => { if (current) warn(messageOf(e)); });
    return () => { current = false; };
  }, []);
  const checked = (fn: () => void) => {
    warn('');
    try { fn(); } catch (e) { warn(messageOf(e)); }
  };
  const matches = items?.filter(item => (item.name + (item.demo ? ' demo' : item.slot === undefined ? ' profile' : ' backup'))
    .toLowerCase().includes(search.trim().toLowerCase()));
  return <Modal title="V20 library" wide onClose={close} locked={busy}>
    <p>These copies are local to this {window.unleashed ? 'app' : 'browser'}. Export important copies to disk before clearing local data.
      {compare ? ' Comparing keeps your draft intact.' : ' All copies open offline.'}</p>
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
          <button className="btn" disabled={busy} onClick={() => checked(() => { load(openNg(item), item); close(); })}>
            {compare ? 'Compare' : 'Open'}
          </button>
        </div>
      </article>)}
    {matches && matches.length > limit && <button className="btn" onClick={() => more(limit + 40)}>Show more copies</button>}
  </Modal>;
}
