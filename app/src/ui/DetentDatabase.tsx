import { HelpButton } from './Help';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Copy, Download, Plus, Trash2 } from 'lucide-react';
import type { Editor } from '../App';
import { BANK_CAPACITY, BANK_SETS, detentBank, newDetentBank, openDetentFile, readBankSet, readTecsSet, renameBank,
  restoreTecsSet, storeBankSet, swapBankSets, TECS_SLOTS, tecsName, type DetentFile } from '../core/detentBank';
import { detentAddresses, detentControls, detentRowWarnings, readDetent, setType, TECS_TYPES } from '../core/detents';
import { draft, push } from '../core/draft';
import { download, slug } from '../session';
import { HistoryButtons, type Step, useEditorKeys } from './EditorTools';
import { SettingRow } from './Settings';
import { DetentTrack } from './DetentTrack';
import { Issues, messageOf, Modal, Notice, range, SelectField } from './shared';
import './detent-bank.css';

type Bank = ReturnType<typeof detentBank>;
type Row = Bank['sets'][number];

const title = (s: Row) => (s.index + 1) + ' · ' + (s.name || (s.count ? 'Unnamed' : 'Empty'));

function stops(bytes: Uint8Array, row: Row) {
  return range(row.count).map(n => readDetent(bytes, row.start + n * 8, 'dtb'));
}

function summary(rows: ReturnType<typeof stops>) {
  return rows.map(({ type, position }) =>
    (TECS_TYPES[type] ?? 'Type ' + type) + (type ? ' ' + position + '%' : '')).join(' · ');
}

function save(data: Uint8Array, name: string) {
  const base = detentBank(data);
  download((slug(name.replace(/\.dtb$/i, '') || base.name || 'detent-sets')) + '.dtb', data);
}

export function DetentDatabase({ source, close }: { source?: DetentFile; close: () => void }) {
  const [history, update] = useState(() => draft(source?.data ?? newDetentBank()));
  const [saved, mark] = useState(history.present.block);
  const [index, pick] = useState(0);
  const [slot, select] = useState(0);
  const [filter, search] = useState('');
  const [inUse, usedOnly] = useState(false);
  const [dialog, ask] = useState<'close' | 'copy' | 'clear' | 'remove'>();
  const [target, choose] = useState(0);
  const [error, warn] = useState('');
  const [message, notify] = useState('');
  const group = useRef({ key: '', time: 0 });
  const data = history.present.block;
  const db = useMemo(() => detentBank(data), [data]);
  const selected = db.sets[index];
  const rows = stops(data, selected);
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = active.current, list = el?.parentElement;
    if (!el || !list) return;
    const diff = el.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (diff < 0) list.scrollTop += diff;
    if (diff + el.offsetHeight > list.clientHeight) list.scrollTop += diff + el.offsetHeight - list.clientHeight;
  }, [index, filter, inUse]);
  const line = Math.min(slot, Math.max(0, selected.count - 1));
  const at = selected.start + line * 8;
  const fields = selected.count ? detentControls(data, at, 'dtb') : undefined;
  const dirty = data !== saved && data.some((value, i) => value !== saved[i]);
  // Compare against the same set and row even when edits moved it inside the packed table.
  const baseline = useMemo(() => {
    const previous = readBankSet(saved, index).records.subarray(line * 8, line * 8 + 8);
    const original = new Uint8Array(saved.length);
    if (at + previous.length <= original.length) original.set(previous, at);
    return original;
  }, [at, index, line, saved]);
  const reset = () => { group.current.key = ''; warn(''); notify(''); };
  const step: Step = move => { reset(); update(move); };
  function edit(make: () => Uint8Array, key = '', done?: () => void) {
    try {
      const next = make();
      const time = performance.now();
      const together = !!key && group.current.key === key && time - group.current.time < 750;
      update(old => push(old, { block: next }, together));
      group.current = { key, time };
      warn(''); notify(''); ask(undefined);
      done?.();
    } catch (e) { warn(messageOf(e)); }
  }
  const jump = (n: number) => { pick(n); select(0); reset(); };
  const exportBank = () => {
    try {
      save(data, source?.name ?? ''); mark(data); reset(); ask(undefined); notify('Database export requested.');
    } catch (e) { warn(messageOf(e)); }
  };
  const ed: Pick<Editor, 'block' | 'original' | 'edit'> = {
    block: data, original: baseline,
    edit(mutate, _conf, key, done) {
      edit(() => { const next = data.slice(); mutate(next); return next; }, key ? index + '/' + line + '/' + key : '', done);
    },
  };
  const visible = db.sets.filter(s => (!inUse || s.count || s.name) && title(s).toLowerCase().includes(filter.trim().toLowerCase()));
  const shift = (n: number) => edit(() => swapBankSets(data, index, n), '', () => jump(n));
  const selectCopy = () => {
    choose(db.sets.find(s => s.index !== index && !s.name && !s.count)?.index ?? (index + 1) % BANK_SETS);
    ask('copy');
  };
  const append = () => edit(() => {
    const item = readBankSet(data, index);
    const records = new Uint8Array(item.records.length + 8);
    records.set(item.records);
    const result = storeBankSet(data, index, { ...item, records });
    setType(result, selected.start + item.records.length, 'dtb', selected.count, 3);
    return result;
  }, '', () => select(selected.count));
  function apply() {
    edit(() => {
      if (dialog === 'clear') return storeBankSet(data, index);
      const item = readBankSet(data, index);
      if (dialog === 'copy') return storeBankSet(data, target, item);
      item.records.copyWithin(line * 8, (line + 1) * 8);
      return storeBankSet(data, index, { ...item, records: item.records.slice(0, -8) });
    }, '', () => {
      if (dialog === 'copy') { search(''); jump(target); }
      if (dialog === 'clear') select(0);
    });
  }
  useEditorKeys({ guard: dirty, step, save: exportBank, busy: !!dialog });
  return <>
    <header className="workspace-bar">
      <button className="icon-btn" aria-label="Back to home" onClick={() => dirty ? ask('close') : close()}><ArrowLeft/></button>
      <h1>Detent database</h1>
      <HelpButton start="DETENTS#manage-a-tecs-database"/>
      <HistoryButtons history={history} step={step}/>
      <button className="btn primary" onClick={exportBank}><Download/>Export .dtb</button>
    </header>
    <main className="work-page dtb-page">
      <div className="spread">
        <div><h2>{source?.name || 'New TECS database'}</h2>
          <small>Offline · {db.used} of {BANK_CAPACITY} records · {db.sets.filter(s => s.count).length} populated sets{dirty && ' · Unsaved'}</small>
        </div>
        <label className="stack">Database name<input maxLength={15} value={db.name}
          onChange={e => edit(() => renameBank(data, e.target.value), 'database')}/></label>
      </div>
      <p className="intro">Experimental VKBDevCfg 0.94.52 format. Use printable ASCII for new names. Keep the original file.
        This editor works offline and sends no commands to a controller.</p>
      {!!error && !dialog && <Notice kind="warn">{error}</Notice>}
      {message && <Notice kind="ok">{message}</Notice>}
      <div className="dtb-cols">
        <section className="panel dtb-browser">
          <div className="spread"><h3>Sets</h3><label className="row"><input type="checkbox" checked={inUse}
            onChange={e => usedOnly(e.target.checked)}/>Hide empty</label></div>
          <input type="search" placeholder="Set number or name" aria-label="Find detent set" value={filter} onChange={e => search(e.target.value)}/>
          <div className="dtb-list">{visible.map(s => <button key={s.index} ref={index === s.index ? active : undefined} aria-pressed={index === s.index}
            aria-label={'Select set ' + (s.index + 1)} onClick={() => jump(s.index)}>
            <span>{title(s)}</span><small>{s.count || '–'}</small>
          </button>)}{!visible.length && <p className="dim">No matching sets.</p>}</div>
        </section>
        <div className="stack dtb-edit">
          <section className="panel">
            <div className="spread"><h3>Set {index + 1}</h3>
              <div className="row">
                <button className="icon-btn" aria-label="Move set up" disabled={!index} onClick={() => shift(index - 1)}><ArrowUp/></button>
                <button className="icon-btn" aria-label="Move set down" disabled={index === BANK_SETS - 1} onClick={() => shift(index + 1)}><ArrowDown/></button>
                <button className="btn" disabled={!selected.count && !selected.name} onClick={selectCopy}><Copy/>Copy set</button>
                <button className="btn" disabled={!selected.count && !selected.name} onClick={() => ask('clear')}>Clear set</button>
              </div>
            </div>
            <label className="stack">Set name<input maxLength={15} value={selected.name}
              onChange={e => edit(() => renameBank(data, e.target.value, index), 'name/' + index)}/></label>
            <div className="row dtb-stops">
              {rows.map((stop, n) => {
                return <button className={'btn' + (n === line ? ' primary' : '')} key={n} aria-label={'Detent ' + (n + 1)}
                  aria-pressed={line === n} onClick={() => select(n)}>{n + 1} · {stop.type ? stop.position + '%' : 'Off'}</button>;
              })}
              <button className="btn" disabled={selected.count >= TECS_SLOTS || !db.remaining} onClick={append}><Plus/>Add detent</button>
            </div>
            {!selected.count ? <p className="dim">Add up to five detents or copy a set into this position.</p> :
              <DetentTrack family="dtb" rows={rows} index={line} select={select}/>}
            <Issues list={detentRowWarnings(rows, 'dtb')}/>
          </section>
          {fields && <section className="panel" key={index + '/' + line}>
            <div className="spread"><h3>Detent {line + 1}</h3>
              <button className="btn ghost" onClick={() => ask('remove')}><Trash2/>Remove detent</button>
            </div>
            <SettingRow ed={ed} def={{ ...fields.type, write: (b, type) => setType(b, at, 'dtb', line, type) }}/>
            {!!fields.type.read(data) && <>
              <SettingRow ed={ed} def={fields.position}/>
              <SettingRow ed={ed} def={fields.width}/>
              {fields.type.read(data) < 4 && <SettingRow ed={ed} def={fields.correction}/>}
              <SettingRow ed={ed} def={fields.soft}/>
              <SettingRow ed={ed} def={fields.event}/>
              {!!fields.event.read(data) && <>
                <SettingRow ed={ed} def={fields.button}/>
                <SettingRow ed={ed} def={fields.pulse}/>
              </>}
            </>}
          </section>}
        </div>
      </div>
    </main>
    {dialog && <Modal title={dialog === 'close' ? 'Unsaved database' : dialog === 'copy' ? 'Copy this set' :
      dialog === 'clear' ? 'Clear this set?' : 'Remove this detent?'} onClose={() => { ask(undefined); warn(''); }}>
      {error && <Notice kind="warn">{error}</Notice>}
      {dialog === 'close' ? <p>Export a .dtb file before closing if you want to keep these changes.</p> :
        dialog === 'copy' ? <>
          <SelectField label="Destination set" choices={db.sets.map(title)} value={target} set={choose}/>
          <p>Replace the destination name and all its detents with set {index + 1}.</p></> :
          <p>{dialog === 'clear' ? 'Remove the name and all detents in this set.' :
            'Remove this record, including any extra settings.'} You can undo this edit.</p>}
      <div className="actions"><button className="btn" onClick={() => { ask(undefined); warn(''); }}>Keep editing</button>
        {dialog === 'close' ? <>
          <button className="btn risky" onClick={close}>Discard and close</button>
          <button className="btn primary" onClick={exportBank}>Export .dtb</button>
        </> : <button className="btn primary" disabled={dialog === 'copy' && target === index} onClick={apply}>Apply to database</button>}
      </div>
    </Modal>}
  </>;
}

export function BankTransfer({ ed, index, close }: { ed: Editor; index: number; close: () => void }) {
  const [file, load] = useState<DetentFile>(() => ({ name: '', data: newDetentBank() }));
  const [target, choose] = useState(0);
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const [mode, select] = useState<'import' | 'export'>('export');
  const [notice, inform] = useState('');
  const profile = readTecsSet(ed.block, index);
  const db = detentBank(file.data);
  const row = db.sets[target];
  const profileRows = detentAddresses(ed.block, index, 'tecsXT')
    .map(at => readDetent(ed.block, at, 'tecsXT')).filter(d => d.type);
  const stored = stops(file.data, row);
  async function open(picked: File) {
    wait(true); warn(''); inform('');
    try {
      const next = await openDetentFile(picked);
      const first = detentBank(next.data).sets.find(s => s.count);
      load(next); choose(first?.index ?? 0); select(first ? 'import' : 'export');
    } catch (e) { warn(messageOf(e)); }
    finally { wait(false); }
  }
  function send() {
    try {
      if (mode === 'import') {
        const result = restoreTecsSet(ed.block, index, readBankSet(file.data, target));
        ed.edit(b => b.set(result), 'static', undefined, close);
      } else {
        const result = storeBankSet(file.data, target, profile);
        save(result, file.name);
        load({ ...file, data: result });
        inform('Export requested. Keep the original database until you check the copy.');
      }
    } catch (e) { warn(messageOf(e)); }
  }
  return <Modal title="Transfer TECS detents" onClose={close} locked={busy}>
    <p>Use a new database or open a .dtb file from VKBDevCfg 0.94.52. This only edits offline copies.</p>
    <label className="stack">Open detent database<input type="file" accept=".dtb" disabled={busy} onChange={e => {
      const f = e.target.files?.[0]; e.target.value = ''; if (f) void open(f);
    }}/></label>
    <section className="panel dtb-exchange">
      <h3>{file.name || 'New database'} · {db.used} records</h3>
      <SelectField label="Database set" value={target} choices={db.sets.map(title)}
        set={n => { choose(n); inform(''); warn(''); }}/>
      <p>{summary(stored) || 'No stored detents'}</p>
      <h3>Profile set {index + 1} · {tecsName(ed.block, index) || 'Unnamed'}</h3>
      <p>{summary(profileRows) || 'No active detents'}</p>
    </section>
    <div className="seg" role="group" aria-label="Transfer direction">
      {(['import', 'export'] as const).map(m => <button key={m} aria-pressed={m === mode} className={m === mode ? 'on' : ''}
        disabled={busy} onClick={() => { select(m); inform(''); }}>
        {m === 'import' ? 'To profile' : 'To database'}</button>)}
    </div>
    <p>{mode === 'import' ? 'Replace the name and all five detents of profile set ' + (index + 1) + '. Empty positions will be cleared. Undo restores the whole set.' :
      'Export a database copy with set ' + (target + 1) + ' replaced. The copy includes the profile set name and active detents in order. Off positions are skipped.'}</p>
    <Issues list={detentRowWarnings(mode === 'import' ? stored : profileRows, 'tecsXT')}/>
    {error && <Notice kind="warn">{error}</Notice>}
    {notice && <Notice kind="ok">{notice}</Notice>}
    <div className="actions">
      <button className="btn" onClick={close} disabled={busy}>Close</button>
      <button className="btn primary" onClick={send} disabled={busy || !!error || (mode === 'import' ? !row.count : !profile.records.length)}>
        {mode === 'import' ? 'Replace in draft' : 'Export .dtb'}</button>
    </div>
  </Modal>;
}
