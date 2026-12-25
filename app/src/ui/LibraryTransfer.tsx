import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, FileUp } from 'lucide-react';
import { listBanks, type Profile } from '../core/library';
import { portableItems, type LibraryBundle, type LibraryItem } from '../core/libraryTransfer';
import { download } from '../session';
import { messageOf, Notice, Toggle } from './shared';
import { Sections } from './Settings';

type Result = { added: number; skipped: number; renamed: number };
type Reply = { archive: Uint8Array } | { bundle: LibraryBundle } | { result: Result } | { error: string };
const PER_PAGE = 40;
const described = (item: LibraryItem) => (item.type === 'profile' ? 'Profile' : 'Macro bank') + (item.backup ? ' backup' : '');

export function LibraryTransfer({ profiles, lock, busy, back }: {
  profiles: Profile[]; lock: (busy: boolean) => void; busy: boolean; back: (result?: string) => void;
}) {
  const [ready, setReady] = useState(false);
  const [items, list] = useState<LibraryItem[]>([]);
  const [bundle, preview] = useState<LibraryBundle>();
  const [mode, setMode] = useState(0);
  const [selected, select] = useState<Set<LibraryItem>>(new Set());
  const [search, filter] = useState('');
  const [page, move] = useState(0);
  const [error, warn] = useState('');
  const [message, status] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const worker = useRef<Worker>();
  const importing = mode === 1;
  const entries = importing ? bundle?.items ?? [] : items;
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? entries.filter(item => [item.name, item.device, item.description, described(item)]
      .some(text => text.toLowerCase().includes(q))) : entries;
  }, [entries, search]);
  const pages = Math.ceil(visible.length / PER_PAGE);
  const reset = (which: number, next: LibraryItem[]) => {
    setMode(which); filter(''); move(0); warn(''); status('');
    select(new Set(next.filter(item => which === 1 || !item.backup)));
  };
  useEffect(() => {
    let live = true;
    listBanks().then(banks => {
      if (!live) return;
      const content = portableItems(profiles, banks).sort((a, b) => b.updated - a.updated);
      list(content); select(new Set(content.filter(item => !item.backup)));
    }).catch(e => { if (live) warn(messageOf(e)); }).finally(() => { if (live) setReady(true); });
    return () => { live = false; worker.current?.terminate(); };
  }, [profiles]);
  function run(job: { mode: 'read'; file: File } | { mode: 'write' | 'import'; items: LibraryItem[] }) {
    if (busy || worker.current) return;
    warn(''); lock(true);
    if (job.mode === 'read') { preview(undefined); select(new Set()); }
    status(job.mode === 'read' ? 'Checking all files…' : job.mode === 'write' ?
      'Creating and verifying the library ZIP…' : 'Saving selected copies…');
    const finish = () => { lock(false); status(''); worker.current?.terminate(); worker.current = undefined; };
    try {
      const w = new Worker(new URL('../libraryTransfer.worker.ts', import.meta.url), { type: 'module' });
      worker.current = w;
      w.onmessage = ({ data }: MessageEvent<Reply>) => {
        finish();
        if ('error' in data) warn(data.error);
        else if ('bundle' in data) {
          preview(data.bundle);
          reset(1, data.bundle.items);
        } else if ('archive' in data) {
          download('vkb-library-' + new Date().toISOString().slice(0, 10) + '.zip', data.archive, 'application/zip');
          status('Verified the archive and requested a download. Keep it somewhere private.');
        } else {
          const { added, renamed, skipped } = data.result;
          back('Added ' + added + ' · Renamed ' + renamed + ' · Skipped ' + skipped +
            ' identical items. Macro banks appear under Macro files.');
        }
      };
      w.onerror = () => { finish(); warn('Could not complete the library transfer. Check available storage and try again.'); };
      w.postMessage(job);
    } catch { finish(); warn('Could not start the library transfer.'); }
  }
  const mark = (rows: LibraryItem[], add: boolean) => {
    const updated = new Set(selected);
    for (const item of rows) {
      if (add) updated.add(item);
      else updated.delete(item);
    }
    select(updated);
  };
  const selectedCount = entries.reduce((n, item) => n + Number(selected.has(item)), 0);
  const over = selectedCount > 4096;
  if (!ready) return <p role="status">Reading profiles and macro banks…</p>;
  return <>
    <div className="spread">
      <button className="btn" disabled={busy} onClick={() => back()}><ArrowLeft/>Library</button>
      <Sections disabled={busy} label="Transfer direction" names={['Export', 'Import']} selected={mode} select={n => {
        if (!busy && n !== mode) reset(n, n ? bundle?.items ?? [] : items);
      }}/>
    </div>
    {importing ? <>
      <p>Import new local copies from a library ZIP. Identical items are skipped and conflicting names get a number. No existing settings or hardware will change.</p>
      <div className="row">
        <input type="file" hidden ref={input} aria-label="Choose library ZIP" accept=".zip" onChange={e => {
          const file = e.currentTarget.files?.[0]; e.currentTarget.value = '';
          if (file) run({ mode: 'read', file });
        }}/>
        <button className="btn" disabled={busy} onClick={() => input.current?.click()}><FileUp/>Open library ZIP</button>
        {bundle && <small>Exported {new Date(bundle.created).toLocaleString()} · {bundle.items.length} items</small>}
      </div>
      {bundle && <Notice kind="warn">Review keyboard, mouse and macro actions before use. Imported copies are unverified. Automatic writes require saving a verified profile from the actual controller.</Notice>}
    </> : <p>The ZIP includes the profiles, macro banks and notes you select. Keep it private. Automatic backups are unselected initially. Game rules and device verification stay on this computer.</p>}
    {error && <Notice kind="warn">{error}</Notice>}
    {message && <Notice kind={busy ? 'info' : 'ok'}>{message}</Notice>}
    {!importing && !items.length && !error && <p className="dim">Save a profile or macro bank to export it here.</p>}
    {!!entries.length && <>
      <input type="search" aria-label="Filter transfer items" placeholder="Search by name, device, notes or type"
        className="search" disabled={busy} value={search} onChange={e => { filter(e.target.value); move(0); }}/>
      <div className="spread">
        <small>{selectedCount} of {entries.length} selected · {visible.length} matching</small>
        <div className="row">
          <button className="link" disabled={busy} onClick={() => mark(visible, true)}>Select matching</button>
          <button className="link" disabled={busy} onClick={() => mark(visible, false)}>Deselect matching</button>
        </div>
      </div>
      <div className="transfer-list">
        {visible.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((item, i) =>
          <Toggle key={i} disabled={busy} checked={selected.has(item)} set={on => mark([item], on)}
            label={<span><b>{item.name}</b><small>{described(item)} · {item.device} · {new Date(item.updated).toLocaleDateString()}</small>
              {item.description && <small>{item.description}</small>}</span>}/>)}
        {!visible.length && <p>No matching items.</p>}
      </div>
      {pages > 1 && <div className="spread">
        <button className="btn" disabled={!page || busy} onClick={() => move(page - 1)}>Previous</button>
        <small>Page {page + 1} of {pages}</small>
        <button className="btn" disabled={page + 1 >= pages || busy} onClick={() => move(page + 1)}>Next</button>
      </div>}
      {over && <Notice kind="warn">Select at most 4,096 items at a time.</Notice>}
      <div className="actions">
        <button className="btn primary" disabled={busy || !selectedCount || over} onClick={() =>
          run({ mode: importing ? 'import' : 'write', items: entries.filter(item => selected.has(item)) })}>
          {importing ? <><FileUp/>Import selected copies</> : <><Download/>Export library ZIP</>}
        </button>
      </div>
    </>}
  </>;
}
