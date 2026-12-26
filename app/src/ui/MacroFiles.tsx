import { useEffect, useMemo, useState } from 'react';
import { Download, FileUp, Save, Trash2 } from 'lucide-react';
import type { Editor } from '../App';
import { profileBaseName } from '../core/block';
import { macroDifferences } from '../core/macroDifferences';
import { ChangedSettings } from './ChangedSettings';
import { deleteBank, listBanks, saveBank, type MacroFile } from '../core/library';
import {
  affectedRows, clearRow, columns, editGroup, emptyBank, enabled, isUsed, legacyMacroProfile, macroProblems, macros, macroSupport,
  sameBank, TIME_SETS, timing,
} from '../core/macros';
import { readMacroFile, readMacros, writeMacros } from '../macroTransfer';
import { download, slug, type Session } from '../session';
import type { DeviceActions } from './operations';
import { Issues, messageOf, Modal, Notice, NumberField, range, Toggle } from './shared';
import type { MacroDraft } from './useMacroDraft';

type ConnectedView = { bank: MacroDraft; ed: Editor; actions: DeviceActions; session: Session };
export type MacroView = ConnectedView | {
  bank: MacroDraft; ed?: undefined; actions: Pick<DeviceActions, 'notify'>; session: { name: string; transport?: undefined };
};

export function MacroDialogs(props: MacroView & { col: number }) {
  const { bank, session, actions, col } = props;
  const close = () => bank.show(undefined);
  switch (bank.dialog) {
    case 'library': return <Files {...props}/>;
    case 'save': return <SaveBank {...props}/>;
    case 'read': return props.ed && <ReadBank {...props}/>;
    case 'write': return props.ed && bank.device && <WriteBank {...props} before={bank.device}/>;
    case 'group': return <Group bank={bank} col={col}/>;
    case 'clear': return <Modal title="Clear macro bank" onClose={close}>
      <p>Remove all actions and continuations from the editor for {session.name}. The eight timing sets are kept. You can undo this.</p>
      <div className="actions"><button className="btn" onClick={close}>Cancel</button>
        <button className="btn risky" onClick={() => {
          bank.edit(b => macros.forEach(row => clearRow(b, row)));
          close(); actions.notify('Cleared the draft macro bank.');
        }}>Clear all rows</button></div>
    </Modal>;
    default: return null;
  }
}

function SaveBank({ bank, session, actions }: MacroView) {
  const [name, rename] = useState(bank.name?.replace(/\.mcr$/i, '') ?? profileBaseName(session.name) + ' macros');
  const [saving, pending] = useState(false), [error, warn] = useState('');
  const close = () => bank.show(undefined);
  return <Modal title="Save macro bank" locked={saving} onClose={close}>
    <p>Macro files include all 118 sequences and their timing sets. Button assignments stay in the controller profile.</p>
    <p>{bank.legacy ? 'Legacy' : 'Current'} timing. The library remembers this choice. When reopening a raw .mcr, check Timing format before editing.</p>
    <label className="field">Bank name<input value={name} disabled={saving} maxLength={120} onChange={e => rename(e.target.value)}/></label>
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="actions">
      <button className="btn" disabled={saving} onClick={() => download(slug(name) + '.mcr', bank.block)}><Download/>Export .mcr</button>
      <button className="btn primary" disabled={saving || !name.trim()} onClick={async () => {
        pending(true);
        try {
          const entry = await saveBank(session, bank.block, name, false, bank.legacy);
          bank.markSaved(bank.block); bank.title(entry.name); actions.notify('Saved “' + entry.name + '” to macro files.'); close();
        } catch (err) { warn(messageOf(err)); pending(false); }
      }}><Save/>Save to library</button>
    </div>
  </Modal>;
}

function Files({ bank, actions }: MacroView) {
  const [files, set] = useState<MacroFile[]>([]), [ready, loaded] = useState(false);
  const [error, warn] = useState(''), [pending, wait] = useState(false), [remove, ask] = useState('');
  const close = () => bank.show(undefined);
  useEffect(() => {
    let closed = false;
    listBanks().then(rows => { if (!closed) { set(rows); loaded(true); } }, err => {
      if (!closed) { warn(messageOf(err)); loaded(true); }
    });
    return () => { closed = true; };
  }, []);
  const use = (name: string, bytes: Uint8Array, legacy?: boolean) => {
    try {
      bank.load(bytes, name, legacy); actions.notify('Loaded “' + name + '” into the macro editor.');
    } catch (err) { warn(messageOf(err)); }
  };
  return <Modal title="Macro files" onClose={close} locked={pending} wide>
    <p>Opening a bank replaces the editor contents. You can undo this. The controller stays unchanged until you write the bank.</p>
    <div className="row">
      <label className="btn import-data"><FileUp/>Import .mcr<input type="file" aria-label="Choose macro file" accept=".mcr" disabled={pending}
        onChange={async e => {
          const f = e.target.files?.[0]; e.target.value = '';
          if (!f) return;
          wait(true);
          try { use(f.name, await readMacroFile(f)); }
          catch (err) { warn(messageOf(err)); }
          finally { wait(false); }
        }}/></label>
      <button className="btn" disabled={pending} onClick={() => use('New bank', emptyBank(), false)}>New blank bank</button>
      <button className="btn" disabled={pending} onClick={() => use('New legacy bank', emptyBank(true), true)}>New legacy bank</button>
    </div>
    {error && <Notice kind="warn">{error}</Notice>}
    {ready && !files.length && <div className="empty">No local macro files or backups yet.</div>}
    {files.map(entry => <div className="spread bank-file" key={entry.id}>
      <div><b>{entry.name}</b> {entry.legacy && <span className="pill">Legacy</span>} {entry.backup && <span className="pill">Backup</span>}
        <small>{entry.device} · {new Date(entry.updated).toLocaleString()}</small></div>
      {remove === entry.id ? <div className="row">
        <button className="btn" onClick={() => ask('')}>Cancel</button>
        <button className="btn risky" disabled={pending} onClick={async () => {
          wait(true);
          try { await deleteBank(entry.id); set(files.filter(e => e !== entry)); ask(''); }
          catch (err) { warn(messageOf(err)); }
          finally { wait(false); }
        }}>Confirm delete</button>
      </div> : <div className="row">
        <button className="icon-btn" aria-label={'Delete ' + entry.name} onClick={() => ask(entry.id)}><Trash2/></button>
        <button className="icon-btn" aria-label={'Export ' + entry.name} onClick={() => download(slug(entry.name) + '.mcr', entry.file)}><Download/></button>
        <button className="btn" disabled={pending} onClick={() => use(entry.name, entry.file, entry.legacy)}>Open</button>
      </div>}
    </div>)}
  </Modal>;
}

function ReadBank({ bank, session, actions }: ConnectedView) {
  const close = () => bank.show(undefined);
  const read = (keep: boolean) => {
    close();
    actions.run(progress => { progress('Reading controller macros…'); return readMacros(session); },
      data => { bank.read(data, keep, legacyMacroProfile(session.original)); actions.notify(keep ? 'Controller bank read. Editor contents kept.' : 'Read macro bank into editor.'); });
  };
  return <ReadBankDialog bank={bank} session={session} read={read} close={close}/>;
}

type BankTarget = Pick<Session, 'original' | 'name' | 'source'>;
type BankDialog = { bank: MacroDraft; session: BankTarget; close: () => void; disabled?: boolean; shared?: boolean };

export function ReadBankDialog({ bank, session, read, close, disabled, shared }: BankDialog & { read: (keep: boolean) => void }) {
  const compare = bank.dirty || bank.device || !sameBank(bank.block, emptyBank(legacyMacroProfile(session.original)));
  return <Modal title="Read controller macros" onClose={close}>
    {disabled && <Notice kind="warn">Controller disconnected. Reopen the controller to read macros.</Notice>}
    {shared && <Notice>V20 uses a shared bank. This checks slot 0 and reads the entire bank twice.</Notice>}
    {macroSupport(session.original) && legacyMacroProfile(session.original) && <Notice>Classic firmware uses legacy timing. This reads the bank twice and compares all 1,024 bytes.</Notice>}
    {macroSupport(session.original) ? <>
      <p>Read the separate 1,024-byte macro bank from {session.name}. Profile edits stay in your workspace.</p>
      {compare && <Notice>Keep your draft to compare it with the current bank before writing. Loading the controller bank replaces the draft and can be undone.</Notice>}
      <div className="actions">
        <button className="btn" onClick={close}>Cancel</button>
        <button className={'btn' + (compare ? '' : ' primary')} disabled={disabled} onClick={() => read(false)}>Read into editor</button>
        {compare && <button className="btn primary" disabled={disabled} onClick={() => read(true)}>Read and keep draft</button>}
      </div>
    </> : <Notice kind="warn">This controller’s timing format is unverified. Hardware transfers are unavailable. You can still import a legacy .mcr file to convert its time sets.</Notice>}
  </Modal>;
}

function WriteBank({ bank, session, actions, before }: ConnectedView & { before: Uint8Array }) {
  const close = () => bank.show(undefined);
  return <WriteBankDialog bank={bank} session={session} close={close} before={before} write={() => {
    close();
    actions.run(progress => writeMacros(session, before, bank.block, progress, bank.legacy), verified => {
      bank.read(verified, false, bank.legacy);
      actions.notify('Macro bank written and verified byte for byte.');
    });
  }}/>;
}

type ReviewProps = BankDialog & { before: Uint8Array; write: () => void };
export function WriteBankDialog(props: ReviewProps) {
  const { bank, session, close } = props;
  const legacy = legacyMacroProfile(session.original);
  if (bank.legacy !== legacy || bank.deviceLegacy !== legacy) return <Modal title="Check macro timing format" onClose={close}>
    <Notice kind="warn">This controller needs {legacy ? 'legacy' : 'current'} timing. Open Timing format in the editor to review the conversion, then read the controller again if needed.</Notice>
    <div className="actions"><button className="btn" onClick={close}>Back to editor</button></div>
  </Modal>;
  return <ReviewBank {...props}/>;
}

function ReviewBank({ bank, session, close, before, write, disabled, shared }: ReviewProps) {
  const [confirmed, accept] = useState(false);
  const changes = useMemo(() => macroDifferences(before, bank.block, bank.legacy), [before, bank.block, bank.legacy]);
  const b = changes.after, rows = affectedRows(before, b);
  const { warnings, errors } = macroProblems(b, session.original, bank.legacy);
  const sets = range(TIME_SETS).filter(i => {
    const was = timing(before, i, bank.legacy), now = timing(b, i, bank.legacy);
    return was.press !== now.press || was.release !== now.release;
  });
  const real = session.source === 'device';
  return <Modal title="Review macro changes" wide onClose={close}>
    <p>Replace the full macro bank on <b>{session.name}</b>. The main profile and its button assignments stay unchanged.</p>
    {disabled && <Notice kind="warn">Controller disconnected. Reopen the controller before writing.</Notice>}
    {shared && <Notice kind="warn">V20 shares this bank across slots. All stored profiles can be affected. Checks use the controller settings you read, excluding any edits in your draft.</Notice>}
    <p>Macros will be <b>{enabled(b, bank.legacy) ? 'enabled' : 'disabled'}</b>. {macros.filter(i => isUsed(b, i)).length} of 118 rows are in use.</p>
    {!!rows.length && <p>Changed rows · {rows.map(i => i + 1).join(', ')}</p>}
    {!!sets.length && <p>Changed timing sets · {sets.map(i => i + 1).join(', ')}</p>}
    {!!changes.preserved.length && <Notice>The controller keeps its reserved {bank.legacy ? 'bits' : 'bytes'} at {changes.preserved.map(n => '0x' + n.toString(16).toUpperCase()).join(', ')}. The imported file stays unchanged.</Notice>}
    {changes.rows.length ? <ChangedSettings rows={changes.rows}/> : !errors.length && <Notice>No writable settings differ from the controller.</Notice>}
    {!!changes.activating.length && <>
      <h3>Existing actions that will become active</h3>
      <p>Enabling the bank also activates these unchanged steps. Review them before writing.</p>
      <ChangedSettings rows={changes.activating}/>
    </>}
    {real && <Notice kind="warn">Experimental hardware command. A verified copy of the previous bank will be stored under Macro files. Keep USB connected until readback finishes.</Notice>}
    <Issues list={warnings}/>
    {!!errors.length && <><h3>Resolve before writing</h3><Issues list={errors}/></>}
    {real && !!changes.rows.length && <Toggle checked={confirmed} set={accept} label="I have reviewed all actions and want to replace the device bank."/>}
    <div className="actions"><button className="btn" onClick={close}>Cancel</button>
      <button className="btn risky" disabled={disabled || !changes.rows.length || !!errors.length || (real && !confirmed)} onClick={write}>Write macro bank</button>
    </div>
  </Modal>;
}

function Group({ bank, col }: { bank: MacroDraft; col: number }) {
  const [kind, choose] = useState<'copy' | 'move' | 'clear' | 'fill'>('copy');
  const [a, start] = useState(bank.row + 1), [z, end] = useState(bank.row + 1);
  const [to, dest] = useState(bank.row < 117 ? bank.row + 2 : 1);
  const [mask, setMask] = useState(15);
  const selected = columns.filter(i => mask & 1 << i);
  const relocate = kind === 'copy' || kind === 'move';
  const overflow = to + z - a > 118;
  const close = () => bank.show(undefined);
  return <Modal title="Edit a range of macros" onClose={close}>
    <label className="field"><span>Operation</span><select value={kind} aria-label="Operation" onChange={e => choose(e.target.value as typeof kind)}>
      <option value="copy">Copy</option><option value="move">Move</option><option value="clear">Clear</option><option value="fill">Fill</option>
    </select></label>
    <NumberField label="First macro" value={a} min={1} max={118} set={start}/>
    <NumberField label="Last macro" value={z} min={1} max={118} set={end}/>
    {relocate ? <>
      <NumberField label="Destination" value={to} min={1} max={118} set={dest}/>
      <Notice kind="warn">{overflow ? 'Destination extends past macro 118.' :
        'Replaces rows ' + to + '–' + (to + z - a) + ' including timing selection and continuation. Calls and button assignments keep their original macro numbers.'}</Notice>
    </> : <>
      <div className="row">{columns.map(i => <Toggle key={i} label={'Step ' + (i + 1)} checked={!!(mask & 1 << i)} set={() => setMask(mask ^ 1 << i)}/>)}</div>
      <p>{kind === 'fill' ? 'Use the action from macro ' + (bank.row + 1) + ', step ' + (col + 1) + ' in every selected step.' :
        'Clearing all four steps also resets the timing selection and continuation.'}</p>
    </>}
    {z < a && <Notice kind="warn">The range must start before it ends.</Notice>}
    <div className="actions"><button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={z < a || (relocate ? overflow || a === to : !mask)} onClick={() => {
        bank.edit(b => {
          const first = a - 1, last = z - 1;
          if (kind === 'move' || kind === 'copy') editGroup(b, { first, last, kind, destination: to - 1 });
          else editGroup(b, { first, last, kind, step: bank.row, col, selected });
        });
        close();
      }}>Apply to draft</button>
    </div>
  </Modal>;
}
