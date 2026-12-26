import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, FileCheck2, FileUp } from 'lucide-react';
import { MODELS } from '../core/firmware';
import { checkFirmware, firmwareIdentity, searchFirmware, type FileCheck, type Identity } from '../core/firmwareCheck';
import { guidedModels } from '../core/firmwareGuide';
import { emptyGuide, FirmwareQuestions } from './FirmwareQuestions';
import { Sections } from './Settings';
import { DOWNLOADS, messageOf, Modal, Notice } from './shared';
import './firmwareCheck.css';

const sources = ['All', 'Release', 'Release archive', 'Developer', 'V20 testing', 'Historical image', 'Historical package'] as const;
const pageSize = 8;

function FirmwareDetails({ model }: { model: Identity }) {
  return <div className="fw-detail">
    <b>{model.title} · {model.version}</b>
    <small>{model.family} · {model.source} · {model.size.toLocaleString()} bytes</small>
    {model.note && <p className={model.source === 'V20 testing' || model.source.startsWith('Historical') ? 'fw-warning' : undefined}>{model.note}</p>}
    {model.source === 'Developer' && <p>Development build. Check compatibility with the exact hardware and configuration format.</p>}
    <code>{model.file}</code>
    <small>SHA-256</small><code>{model.digest}</code>
    {model.packageName && <><small>Original package</small><code>{model.packageName}</code></>}
    {model.members && <><small>Firmware files in this package</small>{model.members.map(name => <code key={name}>{name}</code>)}</>}
  </div>;
}

function FileResult({ file, index }: { file: FileCheck; index: number }) {
  const { match, duplicate, error, digest, name } = file;
  return <details className="fw-result" open={index === 0}>
    <summary><span>{index + 1} · <bdi>{name}</bdi></span>
      <span className={'pill ' + (match?.source.startsWith('Release') ? 'ok' : 'warn')}>{match ?
        match.version + ' · ' + match.source : 'Unknown'}</span>
    </summary>
    {duplicate && <p>Same contents as file {duplicate}.</p>}
    {error && <><p>{error}</p>{digest && <code>SHA-256 {digest}</code>}</>}
    {match && <>
      {name !== match.file && <p>The supplied name differs from the catalog. Use the identity below to check your hardware.</p>}
      <FirmwareDetails model={match}/>
    </>}
  </details>;
}

export default function FirmwareCheck({ initial, close }: { initial?: File[]; close: () => void }) {
  const [tab, select] = useState(initial ? 1 : 0);
  const [guide, change] = useState(emptyGuide);
  const [source, filter] = useState<typeof sources[number]>('All');
  const [query, search] = useState('');
  const [limit, show] = useState(pageSize);
  const [checked, display] = useState<FileCheck[]>([]);
  const [busy, wait] = useState(false), [error, warn] = useState('');
  const pending = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const inspect = useCallback(async (files: File[]) => {
    pending.current?.abort();
    const operation = pending.current = new AbortController();
    wait(true); warn(''); display([]); show(pageSize);
    try {
      const result = await checkFirmware(files, operation.signal);
      if (!operation.signal.aborted) display(result);
    } catch (e) {
      if (!operation.signal.aborted) warn(messageOf(e));
    } finally {
      if (!operation.signal.aborted) { wait(false); pending.current = null; }
    }
  }, []);
  useEffect(() => {
    if (initial?.length) void inspect(initial);
    return () => { pending.current?.abort(); };
  }, [initial, inspect]);
  const results = tab === 0 ? guidedModels(MODELS, guide.family, guide.variant, guide.mount)
    .map(m => firmwareIdentity(m.digest, m.size)!) : tab === 2 ? searchFirmware(query, source) : [];
  const count = tab === 1 ? checked.length : results.length;
  const matches = checked.filter(f => f.match).length;
  const duplicates = checked.filter(f => f.duplicate).length;
  return <Modal wide title="Firmware guide" onClose={close}>
    <div className="fw-check">
      <div className="spread">
        <Sections label="Firmware guide tools" names={['Identify hardware', 'Check files', 'Catalog']} selected={tab}
          select={n => { select(n); show(pageSize); }}/>
        <a className="link row" target="_blank" rel="noreferrer" href={DOWNLOADS}>VKB downloads <ExternalLink size={14}/></a>
      </div>
      <small>This guide works offline. It does not connect to a controller or install firmware.</small>
      {tab === 0 && <>
        <p>Find the files for your hardware in the 2.20.C release. Check the labels on the physical controller, including the attached grip and adapters.</p>
        <div className="fw-questions"><FirmwareQuestions guide={guide} disabled={false}
          changeGuide={value => { change(value); show(pageSize); }}/></div>
        {results.length > 1 && <p>Several images use this hardware. Match the exact grip, twist option, pedals and operating mode.</p>}
        <button className="link" onClick={() => { select(2); filter('Release'); search(''); show(pageSize); }}>Browse all release images</button>
      </>}
      {tab === 1 && <>
        <p>Select .vkb files, the 2.20.C ZIP or historical ZIP and RAR packages. Checks run locally and never unpack archives. A match identifies the file only.</p>
        <div className="row">
          <input hidden type="file" multiple ref={input} aria-label="Files to check" accept=".vkb,.zip,.rar" disabled={busy}
            onChange={e => {
              const files = Array.from(e.currentTarget.files ?? []);
              e.currentTarget.value = '';
              if (files.length) void inspect(files);
            }}/>
          <button className="btn primary" disabled={busy} onClick={() => input.current?.click()}>
            <FileUp/>{busy ? 'Checking…' : 'Choose firmware files'}
          </button>
          {!!checked.length && <button className="btn" onClick={() => display([])}>Clear results</button>}
          <small>Up to 192 files · 32 MB total</small>
        </div>
        {error && <Notice kind="warn">{error}</Notice>}
        {!!checked.length && <div className="row" role="status"><FileCheck2 size={18}/>
          {matches} of {checked.length} matched the catalog · {duplicates} {duplicates === 1 ? 'duplicate' : 'duplicates'}
        </div>}
        {checked.slice(0, limit).map((file, i) => <FileResult key={i + file.name + file.digest} file={file} index={i}/>)}
      </>}
      {tab === 2 && <>
        <div className="fw-questions">
          <label className="field">Collection<select value={source}
            onChange={e => { filter(sources[e.currentTarget.selectedIndex]); show(pageSize); }}>
            {sources.map(s => <option key={s}>{s}</option>)}
          </select></label>
          <label className="field">Find firmware<input type="search" maxLength={160} value={query} placeholder="Model, version or digest"
            onChange={e => { search(e.target.value); show(pageSize); }}/></label>
        </div>
        <small role="status">{results.length} {results.length === 1 ? 'entry' : 'entries'} · 54 release images, the release ZIP, 57 developer builds, 50 V20 test images, 73 historical images and 51 historical packages</small>
        {!results.length && <p>No matching entry. Try a shorter name or select All.</p>}
      </>}
      {results.slice(0, limit).map(m => <details className="fw-result" key={m.digest} open={results.length === 1}>
        <summary><span>{m.title}</span><span className={m.source.startsWith('Release') ? 'pill' : 'pill warn'}>{m.version} · {m.source}</span></summary>
        <FirmwareDetails model={m}/>
      </details>)}
      {limit < count && <button className="btn" onClick={() => show(n => n + pageSize)}>Show more · {count - limit} remaining</button>}
      <p className="dim">For a normal update, connect your controller and open Firmware. Keep an original backup and confirm the correct bootloader first.</p>
    </div>
  </Modal>;
}
