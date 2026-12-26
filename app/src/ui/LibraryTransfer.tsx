import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, FileUp, FolderOpen } from 'lucide-react';
import { formatFirmware, formatName, PROFILE_ACCEPT } from '../core/block';
import { FILE_LIMIT, LIBRARY_ACCEPT, selectLibraryFiles } from '../core/libraryFiles';
import { identifyPair, type OpenBoth } from '../core/gladiatorPair';
import type { IncomingTransfer } from '../core/dropped';
import type { FileCheck, TransferJob, TransferPreview, TransferReply } from '../core/transferWorker';
import type { NgPortable } from '../core/v20Transfer';
import { listBanks, type Profile } from '../core/library';
import { portableItems, type LibraryItem } from '../core/libraryTransfer';
import { download } from '../session';
import { messageOf, Notice, Toggle } from './shared';
import { Sections } from './Settings';

type Copy = LibraryItem | NgPortable;
type Options = { initial?: IncomingTransfer; openBoth?: OpenBoth; lock: (busy: boolean) => void; busy: boolean; back: (result?: string, backups?: boolean) => void };
const PER_PAGE = 40;
const backup = (item: Copy) => 'type' in item ? item.backup : item.slot !== undefined;

function described(item: Copy) {
  if ('extension' in item) {
    const kind = item.demo ? 'Demo' : item.slot === undefined ? 'Profile' :
      'Backup · Slot ' + item.slot + ' · FW ' + formatFirmware(item.version!);
    return kind + ' · .' + item.extension;
  }
  const kind = item.type === 'profile' ? formatName(item.file.length) + ' profile' : 'Macro bank';
  return kind + (item.backup ? ' backup' : '') + ' · ' + item.device;
}

export function LibraryTransfer({ profiles, ...options }: Options & { profiles: Profile[] }) {
  const [items, list] = useState<LibraryItem[]>();
  const [error, warn] = useState('');
  useEffect(() => {
    let live = true;
    listBanks().then(banks => {
      if (live) list(portableItems(profiles, banks).sort((a, b) => b.updated - a.updated));
    }).catch(e => { if (live) warn(messageOf(e)); });
    return () => { live = false; };
  }, [profiles]);
  if (error) return <Notice kind="warn">{error}</Notice>;
  if (!items) return <p role="status">Reading profiles and macro banks…</p>;
  return <TransferPanel {...options} items={items}/>;
}

type Panel = Options & ({ v20: true; items: NgPortable[] } | { v20?: false; items: LibraryItem[] });

export function TransferPanel({ items, v20, busy, lock, back, initial, openBoth }: Panel) {
  const [bundle, preview] = useState<TransferPreview<Copy>>();
  const [mode, setMode] = useState(initial ? 1 : 0);
  const [selected, select] = useState<Set<Copy>>(() => new Set(items.filter(item => !backup(item))));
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
    return q ? entries.filter(item => [item.name, 'description' in item ? item.description : '', described(item)]
      .some(text => text.toLowerCase().includes(q))) : entries;
  }, [entries, search]);
  const pages = Math.ceil(visible.length / PER_PAGE);
  const reset = (which: number, next: Copy[]) => {
    setMode(which); filter(''); move(0); warn(''); status('');
    select(new Set(next.filter(item => which === 1 || !backup(item))));
  };
  useEffect(() => () => { worker.current?.terminate(); }, []);
  const consumed = useRef(false);
  useEffect(() => {
    if (!initial || consumed.current || busy) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      consumed.current = true;
      run(initial);
    });
    return () => { active = false; };
  }, [initial, busy]);
  function chooseFiles(source: HTMLInputElement) {
    if (!source.files?.length || busy || worker.current) return;
    try {
      if (v20) {
        if (source.files.length > FILE_LIMIT) throw new Error('Select up to 4,096 V20 files at a time.');
        run({ mode: 'files', files: Array.from(source.files), ignored: 0 });
      } else run({ mode: 'files', ...selectLibraryFiles(source.files, source === loose.current) });
    }
    catch (e) { preview(undefined); select(new Set()); warn(messageOf(e)); }
    finally { source.value = ''; }
  }
  function finish() {
    worker.current?.terminate(); worker.current = undefined;
    lock(false); setScanning(false); status('');
  }
  function run(job: TransferJob<Copy>) {
    if (busy || worker.current) return;
    warn(''); lock(true);
    const reading = job.mode === 'read' || job.mode === 'files';
    if (reading) { preview(undefined); select(new Set()); setScanning(true); }
    status(reading ? 'Checking all files…' : job.mode === 'write' ?
      'Creating and verifying the library ZIP…' : 'Saving selected copies…');
    try {
      const w = v20 ? new Worker(new URL('../v20Transfer.worker.ts', import.meta.url), { type: 'module' }) :
        new Worker(new URL('../libraryTransfer.worker.ts', import.meta.url), { type: 'module' });
      worker.current = w;
      w.onmessage = ({ data }: MessageEvent<TransferReply<Copy>>) => {
        if (worker.current !== w) return;
        finish();
        if ('error' in data) warn(data.error);
        else if ('bundle' in data) {
          preview(data.bundle);
          reset(1, data.bundle.items);
        } else if ('archive' in data) {
          download((v20 ? 'vkb-v20-library-' : 'vkb-library-') + new Date().toISOString().slice(0, 10) + '.zip', data.archive, 'application/zip');
          status('Verified the archive and requested a download. Keep it somewhere private.');
        } else {
          const { added, renamed, skipped } = data.result;
          back('Added ' + added + ' · Renamed ' + renamed + ' · Skipped ' + skipped +
            ' identical items.' + (v20 ? ' V20 transfers open offline.' :
              ' Macro banks appear under Macro files. Profile backups appear under Backups.'),
            !v20 && job.mode === 'import' && job.items.some(i => 'type' in i && i.type === 'profile') &&
              job.items.every(i => 'type' in i && (i.type === 'macro' || i.backup)));
        }
      };
      w.onerror = () => { if (worker.current !== w) return; finish(); warn('Could not complete the library transfer. Check available storage and try again.'); };
      w.postMessage(job);
    } catch { finish(); warn('Could not start the library transfer.'); }
  }
  const mark = (rows: Copy[], add: boolean) => {
    const updated = new Set(selected);
    for (const item of rows) {
      if (add) updated.add(item);
      else updated.delete(item);
    }
    select(updated);
  };
  const selectedCount = entries.reduce((n, item) => n + Number(selected.has(item)), 0);
  const over = selectedCount > FILE_LIMIT;
  const pair = useMemo(() => {
    if (v20 || !openBoth || selectedCount !== 2) return;
    const chosen = entries.filter((item): item is LibraryItem => selected.has(item) && 'type' in item && item.type === 'profile');
    return identifyPair(chosen);
  }, [v20, !!openBoth, selectedCount, entries, selected]);
  async function openPair() {
    if (busy || !pair || !openBoth) return;
    lock(true); warn(''); status('Opening both Gladiators…');
    try { await openBoth(pair); }
    catch (e) { warn(messageOf(e)); lock(false); status(''); }
  }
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
        <input type="file" hidden ref={input} aria-label={v20 ? 'Choose V20 library ZIP' : 'Choose library ZIP'} accept=".zip" onChange={e => {
          const file = e.currentTarget.files?.[0]; e.currentTarget.value = '';
          if (file) run({ mode: 'read', file });
        }}/>
        <button className="btn" disabled={busy} onClick={() => input.current?.click()}><FileUp/>{v20 ? 'Open V20 library ZIP' : 'Open library ZIP'}</button>
        <input type="file" hidden multiple ref={loose} aria-label={v20 ? 'Choose V20 files' : 'Choose VKB files'} accept={v20 ? PROFILE_ACCEPT : LIBRARY_ACCEPT}
          onChange={event => chooseFiles(event.currentTarget)}/>
        <button className="btn" disabled={busy} onClick={() => loose.current?.click()}><FileUp/>{v20 ? 'Select V20 files' : 'Select VKB files'}</button>
        {!v20 && 'webkitdirectory' in HTMLInputElement.prototype && <>
          <input type="file" hidden multiple ref={folder} aria-label="Choose VKB folder" {...{ webkitdirectory: '' }}
            onChange={event => chooseFiles(event.currentTarget)}/>
          <button className="btn" disabled={busy} onClick={() => folder.current?.click()}><FolderOpen/>Select folder</button>
        </>}
      </div>
      {!bundle && (v20 ? <small>Select V20 .cfg or .bak files (6,208 bytes) or raw .bin pairs (6,144 bytes). A raw pair has no file checksum. Only use copies you trust.</small> : <small>Classic, XT and XT2 profiles (.cfg, .bin), backups (.bak) and macro banks (.mcr). Use Select VKB files for profile ZIPs. Folder selection includes subfolders and skips ZIPs. Files stay on this device.</small>)}
      {bundle && ('created' in bundle ?
        <small>Exported {new Date(bundle.created).toLocaleString()} · {bundle.items.length} items</small>
        : <FileSummary review={bundle}/>)}
      {!!bundle?.items.length && <Notice kind="warn">{v20 ? 'These copies are for offline editing and comparison. Importing a backup cannot authorize a restore to a controller.' :
        'Check keyboard, mouse and macro actions before use. Imported copies are unverified and can’t trigger automatic writes.'}</Notice>}
    </> : v20 ? <p>Move V20 profiles and backups between libraries. Keep the ZIP private. Automatic backups start unchecked. Controller verification, game rules and macros stay here.</p> : <p>The ZIP includes the profiles, macro banks and notes you select. Keep it private. Automatic backups are unselected initially. Game rules and device verification stay on this computer.</p>}
    {error && <Notice kind="warn">{error}</Notice>}
    {message && <Notice kind={busy ? 'info' : 'ok'}>{message} {scanning && <button className="link" onClick={finish}>Cancel check</button>}</Notice>}
    {!importing && !items.length && !error && <p className="dim">{v20 ? 'Save a V20 copy to export it here.' : 'Save a profile or macro bank to export it here.'}</p>}
    {!!entries.length && <>
      <input type="search" aria-label="Filter transfer items" placeholder={v20 ? 'Search by name, slot or type' : 'Search by name, device, notes or type'}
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
            label={<span><b>{item.name}</b><small>{described(item)} · {new Date('updated' in item ? item.updated : item.created).toLocaleDateString()}</small>
              {'description' in item && item.description && <small>{item.description}</small>}</span>}/>)}
        {!visible.length && <p>No matching items.</p>}
      </div>
      {pages > 1 && <div className="spread">
        <button className="btn" disabled={!page || busy} onClick={() => move(page - 1)}>Previous</button>
        <small>Page {page + 1} of {pages}</small>
        <button className="btn" disabled={page + 1 >= pages || busy} onClick={() => move(page + 1)}>Next</button>
      </div>}
      {over && <Notice kind="warn">Select at most 4,096 items at a time.</Notice>}
      {pair && <p className="dim">Left · {pair.left.name} &nbsp; / &nbsp; Right · {pair.right.name}. Open both as new offline workspaces without saving copies or changing either controller.</p>}
      <div className="actions">
        {pair && <button className="btn" disabled={busy} onClick={openPair}>Open in Dual Gladiators</button>}
        <button className="btn primary" disabled={busy || !selectedCount || over} onClick={() =>
          run({ mode: importing ? 'import' : 'write', items: entries.filter(item => selected.has(item)) })}>
          {importing ? <><FileUp/>Import selected copies</> : <><Download/>{v20 ? 'Export V20 library ZIP' : 'Export library ZIP'}</>}
        </button>
      </div>
    </>}
  </>;
}

function FileSummary({ review: { items, rejected, ignored } }: { review: FileCheck<Copy> }) {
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
