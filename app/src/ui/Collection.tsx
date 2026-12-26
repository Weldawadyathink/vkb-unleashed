import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Download, FileUp, RefreshCw } from 'lucide-react';
import type { CollectionPreview, CollectionReply, CollectionRequest, CollectionRow, ImportSummary } from '../core/collection';
import { download } from '../session';
import { messageOf, Modal, Notice, Toggle } from './shared';
import './collection.css';

const kinds = {
  profile: 'Profiles', macro: 'Macro banks', v20: 'V20 profiles', sheet: 'Binding sheets',
  names: 'Control names', rules: 'Game rules',
};
const titles = { ...kinds, profile: 'Profile', macro: 'Macro bank', sheet: 'Binding sheet', v20: 'V20 profile' };
const attachment = ({ type }: CollectionRow) => type === 'names' || type === 'rules';
const pageSize = 40;
const steps = { list: 'Reading saved items…', open: 'Checking backup files…', export: 'Building and checking ZIP…',
  import: 'Adding copies…', save: 'Preparing file…' };

export function Collection({ initial, close }: { initial?: File; close: () => void }) {
  const [preview, show] = useState<CollectionPreview>();
  const [summary, results] = useState<ImportSummary[]>();
  const [progress, status] = useState('');
  const [notice, confirm] = useState('');
  const [error, warn] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const worker = useRef<Worker>();
  const pending = useRef<CollectionRequest['action']>();
  const [selected, choose] = useState(new Set<number>());
  const [query, search] = useState('');
  const [kind, filter] = useState('');
  const [limit, more] = useState(pageSize);
  const busy = !!progress;
  const local = preview?.source === 'local';

  function reset() {
    search(''); filter(''); more(pageSize); choose(new Set()); show(undefined); results(undefined);
  }
  function send(job: CollectionRequest) {
    if (pending.current) return;
    if (job.action === 'open' || job.action === 'list') reset();
    warn(''); confirm('');
    const finish = () => { pending.current = undefined; status(''); };
    const failed = () => {
      worker.current?.terminate(); worker.current = undefined;
      finish(); reset(); warn('Could not access the libraries. Check storage and reopen the backup.');
    };
    try {
      const w = worker.current ??= new Worker(new URL('../collection.worker.ts', import.meta.url), { type: 'module' });
      pending.current = job.action;
      status(steps[job.action]);
      w.onerror = w.onmessageerror = failed;
      w.onmessage = ({ data }: MessageEvent<CollectionReply>) => {
        if (worker.current !== w) return;
        finish();
        if ('error' in data) warn(data.error);
        else if ('preview' in data) {
          const { rows } = data.preview;
          show(data.preview);
          choose(new Set(rows.flatMap((row, i) => attachment(row) ? [] : [i])));
        } else if ('summary' in data) results(data.summary);
        else {
          try {
            download(data.name, data.file, data.name.endsWith('.zip') ? 'application/zip' : 'application/json');
            confirm('Download requested. Keep ' + data.name + ' private.');
          } catch (e) { warn(messageOf(e)); }
        }
      };
      w.postMessage(job);
    } catch { failed(); }
  }
  useEffect(() => {
    send(initial ? { action: 'open', file: initial } : { action: 'list' });
    const guard = (e: BeforeUnloadEvent) => {
      if (pending.current === 'import') { e.preventDefault(); e.returnValue = true; }
    };
    window.addEventListener('beforeunload', guard);
    return () => {
      window.removeEventListener('beforeunload', guard);
      worker.current?.terminate(); worker.current = undefined;
      pending.current = undefined;
    };
  }, [initial]);

  const { copies, extras, types } = useMemo(() => {
    const copies: number[] = [], extras: number[] = [], types = new Map<string, number>();
    for (const [i, row] of (preview?.rows ?? []).entries()) {
      if (!local && attachment(row)) { extras.push(i); continue; }
      copies.push(i); types.set(row.type, (types.get(row.type) ?? 0) + 1);
    }
    return { copies, extras, types };
  }, [preview, local]);
  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    return copies.filter(i => {
      const item = preview!.rows[i];
      return (!kind || item.type === kind) && (!q || (item.name + ' ' + item.detail).toLowerCase().includes(q));
    });
  }, [copies, preview, kind, query]);
  const selectedSize = preview ? Array.from(selected).reduce((n, i) => n + preview.rows[i].bytes, 0) : 0;
  const all = filtered.every(i => selected.has(i));
  const toggle = (indices: number[], value: boolean) => {
    const next = new Set(selected);
    for (const index of indices) {
      if (value) next.add(index); else next.delete(index);
    }
    choose(next); results(undefined); confirm(''); warn('');
  };
  const invalid = selected.size > 4096 || selectedSize > 24 * 1024 * 1024;
  return <Modal title="Library backup" wide locked={busy} onClose={close}>
    <div className="collection-switch">
      <button className="btn" disabled={busy} onClick={() => send({ action: 'list' })}>
        {local ? <><RefreshCw/>Refresh saved copies</> : <><Archive/>Back up saved copies</>}
      </button>
      <button className="btn" disabled={busy} onClick={() => fileInput.current?.click()}><FileUp/>Open backup ZIP</button>
      <input hidden type="file" accept=".zip" aria-label="Library backup ZIP" ref={fileInput} onChange={e => {
        const file = e.target.files?.[0]; e.target.value = '';
        if (file) send({ action: 'open', file });
      }}/>
    </div>
    {progress && <p role="status">{progress}</p>}
    {error && <Notice kind="warn">{error}</Notice>}
    {preview && <>
      <div>
        <h3>{local ? 'Saved on this device' : 'Backup from ' + new Date(preview.created).toLocaleString()}</h3>
        <p className="dim">{local ?
          'Move saved copies between the web and desktop apps. Save open drafts first. The ZIP excludes device IDs, approvals and app preferences.' :
          'Review the files before adding them. Stored profiles stay offline. Each library imports separately, skips exact copies and renames conflicts.'}</p>
      </div>
      {preview.warnings.length > 0 && <Notice kind="warn">{preview.warnings.map((warning, i) => <div key={i}>{warning}</div>)}</Notice>}
      {local && (types.has('rules') || types.has('names')) &&
        <Notice>Control names and game rules are optional. These JSON files can include private labels and game names. Review them on the destination controller before use.</Notice>}
      {!preview.rows.length && <Notice>No saved items yet. Save a profile, macro bank or binding sheet, or open a library backup from another device.</Notice>}
      {copies.length > 0 && <>
        <div className="collection-filters">
          <input aria-label="Search saved items" placeholder="Search by name or controller" type="search" value={query}
            onChange={e => { search(e.target.value); more(pageSize); }}/>
          <select aria-label="Item type" value={kind} onChange={e => { filter(e.target.value); more(pageSize); }}>
            <option value="">All types ({copies.length})</option>
            {Object.entries(kinds).map(([id, name]) => types.has(id) && <option key={id} value={id}>{name} ({types.get(id)})</option>)}
          </select>
        </div>
        <div className="spread">
          <Toggle label={'Select all matching (' + filtered.length + ')'} checked={all && !!filtered.length} disabled={busy || !filtered.length}
            set={value => toggle(filtered, value)}/>
          <button className="link" disabled={busy || !selected.size} onClick={() => toggle(copies, false)}>Clear selection</button>
        </div>
        {!filtered.length ? <p>No matching items. Selections outside this filter are kept.</p> :
          <div className="collection-rows" role="group" aria-label="Backup items" key={kind + ':' + query}>
            {filtered.slice(0, limit).map(i => {
              const row = preview.rows[i];
              return <div key={i} className="collection-row"><Toggle disabled={busy} checked={selected.has(i)}
                label={<span><b>{row.name}</b><small>{titles[row.type]}{row.detail && ' · ' + row.detail}</small></span>}
                set={value => toggle([i], value)}/></div>;
            })}
            {limit < filtered.length && <button className="btn ghost" onClick={() => more(limit + pageSize)}>Show more items</button>}
          </div>}
        {invalid && <Notice kind="warn">Select at most 4,096 files and 24 MiB, including the index. Split larger libraries across several backups.</Notice>}
        <div className="spread">
          <span>{selected.size} selected in total · {Math.ceil(selectedSize / 1024).toLocaleString()} KiB</span>
          <button className="btn primary" disabled={busy || invalid || !selected.size}
            onClick={() => send({ action: local ? 'export' : 'import', selected: [...selected].sort((a, b) => a - b) })}>
            {local ? <><Download/>Save backup ZIP</> : <><Archive/>Import copies</>}
          </button>
        </div>
      </>}
      {summary && <div className="collection-summary">{summary.map(({ name, outcome }) =>
        <Notice key={name} kind={typeof outcome === 'string' ? 'warn' : 'ok'}><b>{name}</b>
          <p>{typeof outcome === 'string' ? outcome : 'Added ' + outcome.added + ' · Renamed ' + outcome.renamed + ' · Skipped ' + outcome.skipped}</p>
        </Notice>)}</div>}
      {extras.length > 0 && <section className="collection-extra">
        <h3>Apply separately</h3>
        <div className="dim">Save a file, open the intended controller and use Control names or Game profiles → Transfer rules. Importing copies above cannot turn on a rule.</div>
        <div className="collection-rows">
          {extras.slice(0, limit).map(i => {
            const row = preview.rows[i];
            return <div className="collection-row" key={i}>
              <div><b>{kinds[row.type]} · {row.name}</b><small>{row.detail}</small></div>
              <button className="btn" disabled={busy} onClick={() => send({ action: 'save', index: i })}><Download/>Save JSON</button>
            </div>;
          })}
          {extras.length > limit && <button className="btn ghost" onClick={() => more(limit + pageSize)}>Show more files</button>}
        </div>
      </section>}
    </>}
    {notice && <Notice kind="ok">{notice}</Notice>}
    <div className="actions"><button className="btn" disabled={busy} onClick={close}>Done</button></div>
  </Modal>;
}
