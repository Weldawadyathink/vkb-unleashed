import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, FileUp, FolderOpen } from 'lucide-react';
import { formatName } from '../core/block';
import { FILE_LIMIT, LIBRARY_ACCEPT, selectLibraryFiles, type FileReview } from '../core/libraryFiles';
import type { TransferJob } from '../libraryTransfer.worker';
import { listBanks, type Profile } from '../core/library';
import { portableItems, type LibraryBundle, type LibraryItem } from '../core/libraryTransfer';
import { download } from '../session';
import { messageOf, Notice, Toggle } from './shared';
import { Sections } from './Settings';

type Result = { added: number; skipped: number; renamed: number };
type Reply = { archive: Uint8Array } | { bundle: LibraryBundle | FileReview } | { result: Result } | { error: string };
const PER_PAGE = 40;
const described = (item: LibraryItem) => (item.type === 'profile' ? formatName(item.file.length) + ' profile' : 'Macro bank') +
  (item.backup ? ' backup' : '');

export function LibraryTransfer({ profiles, lock, busy, back }: {
  profiles: Profile[]; lock: (busy: boolean) => void; busy: boolean; back: (result?: string, backups?: boolean) => void;
}) {
  const [ready, setReady] = useState(false);
  const [items, list] = useState<LibraryItem[]>([]);
  const [bundle, preview] = useState<LibraryBundle | FileReview>();
  const [mode, setMode] = useState(0);
  const [selected, select] = useState<Set<LibraryItem>>(new Set());
  const [search, filter] = useState('');
  const [page, move] = useState(0);
  const [error, warn] = useState('');
  const [message, status] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const loose = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const worker = useRef<Worker>();
  const [scanning, setScanning] = useState(false);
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
  function chooseFiles(source: HTMLInputElement) {
    if (!source.files?.length || busy || worker.current) return;
    try { run({ mode: 'files', ...selectLibraryFiles(source.files, source === loose.current) }); }
    catch (e) { preview(undefined); select(new Set()); warn(messageOf(e)); }
    finally { source.value = ''; }
  }
  function finish() {
    worker.current?.terminate(); worker.current = undefined;
    lock(false); setScanning(false); status('');
  }
  function run(job: TransferJob) {
    if (busy || worker.current) return;
    warn(''); lock(true);
    const reading = job.mode === 'read' || job.mode === 'files';
    if (reading) { preview(undefined); select(new Set()); setScanning(true); }
    status(reading ? 'Checking all files…' : job.mode === 'write' ?
      'Creating and verifying the library ZIP…' : 'Saving selected copies…');
    try {
      const w = new Worker(new URL('../libraryTransfer.worker.ts', import.meta.url), { type: 'module' });
      worker.current = w;
      w.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (worker.current !== w) return;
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
            ' identical items. Macro banks appear under Macro files. Profile backups appear under Backups.',
            job.mode === 'import' && job.items.some(i => i.type === 'profile') &&
              job.items.every(i => i.type === 'macro' || i.backup));
        }
      };
      w.onerror = () => { if (worker.current !== w) return; finish(); warn('Could not complete the library transfer. Check available storage and try again.'); };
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
  const over = selectedCount > FILE_LIMIT;
  if (!ready) return <p role="status">Reading profiles and macro banks…</p>;
  return <>
    <div className="spread">
      <button className="btn" disabled={busy} onClick={() => back()}><ArrowLeft/>Library</button>
      <Sections disabled={busy} label="Transfer direction" names={['Export', 'Import']} selected={mode} select={n => {
        if (!busy && n !== mode) reset(n, n ? bundle?.items ?? [] : items);
      }}/>
    </div>
    {importing ? <>
      {!bundle && <p>Review files before saving local copies. The app skips identical entries and numbers conflicting names.</p>}
      <div className="row">
        <input type="file" hidden ref={input} aria-label="Choose library ZIP" accept=".zip" onChange={e => {
          const file = e.currentTarget.files?.[0]; e.currentTarget.value = '';
          if (file) run({ mode: 'read', file });
        }}/>
        <button className="btn" disabled={busy} onClick={() => input.current?.click()}><FileUp/>Open library ZIP</button>
        <input type="file" hidden multiple ref={loose} aria-label="Choose VKB files" accept={LIBRARY_ACCEPT}
          onChange={event => chooseFiles(event.currentTarget)}/>
        <button className="btn" disabled={busy} onClick={() => loose.current?.click()}><FileUp/>Select VKB files</button>
        {'webkitdirectory' in HTMLInputElement.prototype && <>
          <input type="file" hidden multiple ref={folder} aria-label="Choose VKB folder" {...{ webkitdirectory: '' }}
            onChange={event => chooseFiles(event.currentTarget)}/>
          <button className="btn" disabled={busy} onClick={() => folder.current?.click()}><FolderOpen/>Select folder</button>
        </>}
      </div>
      {!bundle && <small>Classic, XT and XT2 profiles (.cfg, .bin), backups (.bak) and macro banks (.mcr). Use Select VKB files for profile ZIPs. Folder selection includes subfolders and skips ZIPs. Files stay on this device.</small>}
      {bundle && ('created' in bundle ?
        <small>Exported {new Date(bundle.created).toLocaleString()} · {bundle.items.length} items</small>
        : <FileSummary review={bundle}/>)}
      {!!bundle?.items.length && <Notice kind="warn">Check keyboard, mouse and macro actions before use. Imported copies are unverified and can’t trigger automatic writes.</Notice>}
    </> : <p>The ZIP includes the profiles, macro banks and notes you select. Keep it private. Automatic backups are unselected initially. Game rules and device verification stay on this computer.</p>}
    {error && <Notice kind="warn">{error}</Notice>}
    {message && <Notice kind={busy ? 'info' : 'ok'}>{message} {scanning && <button className="link" onClick={finish}>Cancel check</button>}</Notice>}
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

function FileSummary({ review: { items, rejected, ignored } }: { review: FileReview }) {
  const [count, show] = useState(PER_PAGE);
  return <>
    <small>{items.length} ready · {rejected.length} unreadable or unsupported · {ignored} ignored</small>
    {rejected.length > 0 && <details className="transfer-issues">
      <summary>Files that couldn’t be opened ({rejected.length})</summary>
      <div className="transfer-list">
        {rejected.slice(0, count).map(({ name, reason }, i) => <p key={i}><b>{name}</b> · {reason}</p>)}
        {count < rejected.length && <button className="link" onClick={() => show(count + PER_PAGE)}>Show more issues</button>}
      </div>
    </details>}
  </>;
}
