import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { BookMarked, Check, Download, Folder, Pencil, Save, Trash2 } from 'lucide-react';
import { BLOCK_SIZE, blockCrcOk, cfgEncrypt, firmwareText, firmwareWord, formatName, loadBlockFile, modelRefusal, profileBaseName, writeRefusal } from '../core/block';
import { changesByArea, importSettings, PROFILE_PARTS, type ImportMode, type Part } from '../core/draft';
import { foreignSigns, stickModel } from '../core/identity';
import type { OpenBoth } from '../core/gladiatorPair';
import type { LibraryDrop } from '../core/dropped';
import type { ControllerBackup } from '../core/backup';
import { deleteProfile, importRecovery, listProfiles, saveProfile, updateProfile, type Profile } from '../core/library';
import { download, profileName, slug, type Session } from '../session';
import { useProfileNames } from './useProfileNames';
import { Diff } from './Diff';
import { messageOf, Modal, Notice, ProfileFile, Toggle } from './shared';

const RebuildOffer = lazy(() => import('./Rebuild').then(m => ({ default: m.RebuildOffer })));
const LibraryTransfer = lazy(() => import('./LibraryTransfer').then(m => ({ default: m.LibraryTransfer })));

export type LoadProfile = (name: string, block: Uint8Array) => void;

export function SaveProfile({ session, block, onClose, onSaved }: {
  session: Session; block: Uint8Array; onClose: () => void; onSaved: (msg: string) => void;
}) {
  const local = useProfileNames().names.get(block[0x1b]);
  const [name, setName] = useState(profileBaseName(session.name));
  const [notes, setNotes] = useState(session.unverifiedRead ? 'From an unverified legacy USB read. Check the original settings before use.' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <Modal title="Save profile" onClose={onClose} locked={busy}>
    <form onSubmit={async e => {
      e.preventDefault();
      setBusy(true);
      try {
        await saveProfile(session, block, name, notes);
        window.dispatchEvent(new Event('profiles-changed'));
        onSaved('Saved “' + name + '” to the local library.');
      } catch (err) { setError(messageOf(err)); }
      finally { setBusy(false); }
    }}>
      <label className="stack">Profile name<input autoFocus value={name} maxLength={120} required onChange={e => setName(e.target.value)}/></label>
      {local && <button type="button" className="link" onClick={() => setName(local)}>Use ID {block[0x1b]} name · {local}</button>}
      <label className="stack">Notes<textarea rows={3} maxLength={2000} value={notes} placeholder="Game, aircraft or setup details" onChange={e => setNotes(e.target.value)}/></label>
      <p className="dim">Includes the current edits, even if you haven’t written them. The local library stays in this {window.unleashed ? 'app' : 'browser'}. Export a .cfg for use elsewhere.</p>
      {session.unverifiedRead && <Notice kind="warn">A new file checksum does not verify the original device data. Keep the unmodified read for reference.</Notice>}
      {session.source === 'demo' && <Notice>Demo profiles contain simulated hardware and calibration. Keep them off real controllers.</Notice>}
      {error && <Notice kind="warn">{error}</Notice>}
      <div className="actions">
        <button className="btn" type="button" disabled={busy} onClick={() => {
          download(name.trim() ? slug(name) + '.cfg' : profileName(session), cfgEncrypt(block)); onSaved('Profile export requested.');
        }}><Download/>Export .cfg</button>
        <button className="btn primary" disabled={busy || !name.trim()}><Save/> Save to library</button>
      </div>
    </form>
  </Modal>;
}

export function Library({ session, block, onClose, load, initial, openBoth }: {
  initial?: LibraryDrop; openBoth?: OpenBoth; session?: Session; block?: Uint8Array; onClose: () => void; load: LoadProfile;
}) {
  const [entries, setEntries] = useState<Profile[]>([]);
  const chooseZip = useRef<HTMLInputElement>(null);
  const [input, consume] = useState(initial?.mode === 'backup' ? undefined : initial);
  const [transfer, move] = useState(!!input);
  const [archive, preview] = useState<ControllerBackup>();
  const [notice, notify] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [backups, showBackups] = useState(false);
  const [editing, edit] = useState<Profile | null>(null);
  const [from, select] = useState<{ name: string; block: Uint8Array } | null>(null);

  const refresh = () => listProfiles().then(setEntries).catch(e => setError(messageOf(e))).finally(() => setBusy(false));
  useEffect(() => {
    let active = true;
    void refresh().then(() => {
      if (active && initial?.mode === 'backup') void inspect(initial.file);
    });
    return () => { active = false; };
  }, []);
  const filtered = entries.filter(p => (p.kind === 'backup') === backups &&
    (p.name + ' ' + p.description + ' ' + p.device).toLowerCase().includes(search.toLowerCase().trim()));
  const open: LoadProfile = (name, data) => {
    if (!block || !session) load(name, data);
    else select({ name, block: data });
  };
  async function change(job: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await job(); window.dispatchEvent(new Event('profiles-changed')); edit(null); await refresh(); }
    catch (e) { setError(messageOf(e)); }
    finally { setBusy(false); }
  }

  async function inspect(file: File) {
    setError(''); notify(''); setBusy(true);
    try { preview(await (await import('../core/backup')).readArchive(file)); }
    catch (err) { setError(messageOf(err)); }
    finally { setBusy(false); }
  }
  return <Modal title={transfer ? 'Transfer library' : archive ? 'Import recovery archive' : from ? 'Compare and load' : editing ? 'Edit profile' : 'Profile library'} onClose={onClose} locked={busy} wide>
    {error && <Notice kind="warn">{error}</Notice>}
    {notice && <Notice kind="ok">{notice}</Notice>}
    {transfer ? <Suspense fallback={<p>Opening library transfer…</p>}>
      <LibraryTransfer initial={input} openBoth={openBoth} profiles={entries} lock={setBusy} busy={busy} back={(result, backups) => {
        consume(undefined); move(false);
        if (result) {
          setBusy(true); notify(result); setSearch(''); showBackups(!!backups);
          window.dispatchEvent(new Event('profiles-changed')); void refresh();
        }
      }}/>
    </Suspense> : archive ? <>
      <h3>{archive.name} {archive.simulated && <span className="pill">Demo</span>}</h3>
      <p className="dim">Firmware {firmwareText(archive.profiles.get(0)!)} · {new Date(archive.created).toLocaleString()}</p>
      {[...archive.profiles.keys()].map(slot => <div className="summary-row" key={slot}>
        <span>Slot {slot}{slot === 0 && ' · primary'}</span><code>slot-{slot}.cfg</code></div>)}
      {archive.macros && <div className="summary-row"><span>Macro bank</span><code>macros.mcr</code></div>}
      <p>Each file will be added as a new local copy. Existing items and connected hardware stay unchanged. Review imported keyboard and mouse actions before writing.</p>
      <div className="actions"><button className="btn" disabled={busy} onClick={() => preview(undefined)}>Cancel</button>
        <button className="btn primary" disabled={busy} onClick={() => change(async () => {
          await importRecovery(archive);
          notify(archive.macros ? 'Profiles imported. Find the bank in Macros → Macro files.' : 'Profiles imported.');
          preview(undefined); setSearch(''); showBackups(false);
        })}>Import copies</button>
      </div>
    </> : from && session && block ? <Compare session={session} current={block} incoming={from} load={load} cancel={() => select(null)}/> :
      editing ? <>
        <label className="stack">Name<input maxLength={120} value={editing.name} onChange={e => edit({ ...editing, name: e.target.value })}/></label>
        <label className="stack">Notes<textarea rows={3} maxLength={2000} value={editing.description} onChange={e => edit({ ...editing, description: e.target.value })}/></label>
        <div className="actions">
          <button className="btn" onClick={() => edit(null)} disabled={busy}>Cancel</button>
          {block && <button className="btn" disabled={busy || !!writeRefusal(loadBlockFile(editing.file), block)}
            onClick={() => { if (confirm('Replace the saved settings in this profile with the current edits?')) void change(() => updateProfile(editing.id, editing.name, editing.description, block)); }}>Replace with current settings</button>}
          <button className="btn primary" disabled={busy} onClick={() => change(() => updateProfile(editing.id, editing.name, editing.description))}>Save details</button>
        </div>
      </> : <>
        <div className="spread">
          <div className="seg">{['Profiles', 'Backups'].map((name, i) =>
            <button key={name} className={backups === !!i ? 'on' : ''} onClick={() => showBackups(!!i)}>{name} ({entries.filter(p => (p.kind === 'backup') === !!i).length})</button>)}</div>
          <div className="row">
            <button className="btn" onClick={() => { notify(''); setError(''); move(true); }} disabled={busy}>Transfer library</button>
            <ProfileFile label="Open from disk" load={open} onError={setError} disabled={busy}/>
            <button className="btn" onClick={() => chooseZip.current?.click()} disabled={busy}>Open recovery ZIP</button>
            <input hidden ref={chooseZip} type="file" accept=".zip" aria-label="Choose recovery ZIP" onChange={event => {
              const file = event.currentTarget.files?.[0]; event.currentTarget.value = '';
              if (file) void inspect(file);
            }}/>
          </div>
        </div>
        <input className="search" placeholder="Filter by name, device or notes" aria-label="Search profiles" value={search} onChange={e => setSearch(e.target.value)}/>
        {busy ? <p>Reading library…</p> : filtered.length === 0
          ? <div className="empty"><Folder/><h3>{search ? 'No matching items' : backups ? 'No backups yet' : 'No profiles yet'}</h3>
            <p>{search ? 'Try a different search.' : backups ? 'A recovery copy is saved before each configuration write.' : 'Open a file, try the demo or connect over USB. Then use Save profile to keep a copy here.'}</p></div>
          : filtered.map(p => <article className="profile-item" key={p.id}>
            <div><b>{p.name}</b><small>{p.device} · {formatName(p.file.length)} · {new Date(p.updated).toLocaleString()}</small>
              {p.description && <p>{p.description}</p>}</div>
            <div className="row">
              {p.kind === 'profile' && <button className="icon-btn" aria-label={'Edit ' + p.name} title="Edit details" onClick={() => {
                try { loadBlockFile(p.file); edit(p); } catch (err) { setError(messageOf(err)); }
              }}><Pencil/></button>}
              <button className="icon-btn" title="Export" aria-label={'Export ' + p.name} onClick={() => download(slug(p.name) + '.cfg', p.file)}><Download/></button>
              <button className="icon-btn" title="Delete" aria-label={'Delete ' + p.name} onClick={() => {
                if (confirm('Permanently delete “' + p.name + '” from the library?')) void change(() => deleteProfile(p.id));
              }}><Trash2/></button>
              <button className="btn" onClick={() => { try { open(p.name, loadBlockFile(p.file)); } catch (err) { setError(messageOf(err)); } }}>{session ? 'Compare' : 'Open'}</button>
            </div>
          </article>)}
        <p className="dim small">Stored only in this {window.unleashed ? 'app' : 'browser'}. Keep an exported .cfg before clearing local data. The latest 20 automatic backups are kept for each controller.</p>
      </>}
  </Modal>;
}

export function Compare({ session, current, incoming, load, cancel }: {
  session: Session; current: Uint8Array; incoming: { name: string; block: Uint8Array }; load: LoadProfile; cancel: () => void;
}) {
  // Use recorded grip types only. Filenames and USB product IDs can be misleading.
  const sourceHand = stickModel(incoming.block).hand;
  const originalHand = stickModel(session.original).hand;
  const draftHand = stickModel(current).hand;
  const compareOriginal = originalHand && originalHand !== sourceHand;
  const targetHand = compareOriginal ? originalHand : draftHand;
  const opposite = sourceHand && targetHand && sourceHand !== targetHand;
  const [mode, setMode] = useState<ImportMode>(() => opposite ? [] : 'preserve');
  const empty = Array.isArray(mode) && !mode.length;
  const refusal = writeRefusal(current, incoming.block);
  const rebuild = !session.unverifiedRead && firmwareWord(current) !== firmwareWord(incoming.block) && !modelRefusal(current, incoming.block);
  const merged = useMemo(() => refusal ? null : importSettings(current, incoming.block, mode), [current, incoming, mode, refusal]);
  const changes = merged && changesByArea(current, merged);
  const signs = merged ? foreignSigns(session.original, merged) : [];
  return <>
    <h3><BookMarked size={18}/> {incoming.name}</h3>
    <p className="dim">Firmware {firmwareText(incoming.block)} · {blockCrcOk(incoming.block) ? 'Checksum valid' : 'Invalid checksum'}</p>
    {opposite && <Notice kind="warn"><b>Opposite grip.</b> The incoming profile uses a {sourceHand}-hand grip.
      The {compareOriginal ? 'original profile' : 'current draft'} uses a {targetHand}-hand grip.
      {!refusal && <> <b>Keep calibration</b> and <b>Entire profile</b> both copy the grip settings.
        To keep the current hardware setup, leave <b>Modules and grips</b> unchecked and verify the contact numbers.</>}</Notice>}
    {rebuild ? <Suspense fallback={<p>Checking profile…</p>}>
      <RebuildOffer session={session} current={current} incoming={incoming} load={load} cancel={cancel}/>
    </Suspense> : refusal ? <Notice kind="warn">{refusal} Use the start screen to inspect the file in its own workspace.</Notice> :
      <>
        <div className="seg">{(['preserve', 'full', 'select'] as const).map((m, i) =>
          <button key={m} className={(m === 'select' ? Array.isArray(mode) : mode === m) ? 'on' : ''} onClick={() => setMode(m === 'select' ? (opposite ? [] : ['buttons']) : m)}>
            {['Keep calibration', 'Entire profile', 'Select sections'][i]}
          </button>)}</div>
        {Array.isArray(mode) && <div className="part-list">
          {(Object.keys(PROFILE_PARTS) as Part[]).filter(key => key !== 'detents' || current.length === BLOCK_SIZE).map(key =>
            <Toggle key={key} label={PROFILE_PARTS[key]} checked={mode.includes(key)} set={on => setMode(on ? [...mode, key] : mode.filter(v => v !== key))}/>)}
        </div>}
        <p>{mode === 'full' ? 'Includes saved calibration, module settings and undecoded tables.' : 'Keeps sensor calibration, controller address, USB identity, interface visibility and undecoded tables.'} Review the differences before loading.</p>
        {signs.map(s => <Notice kind="warn" key={s}>{s}</Notice>)}
        {empty ? <Notice>Choose at least one section to compare.</Notice> : merged && changes?.length ? <Diff session={session} before={current} after={merged}/> :
          <Notice>No differences in the selected settings.</Notice>}
      </>}
    {!rebuild && <div className="actions"><button className="btn" onClick={cancel}>Back</button>
      <button className="btn primary" disabled={empty || !merged || !changes?.length} onClick={() => merged && load(incoming.name, merged)}><Check/>Load into editor</button>
    </div>}
  </>;
}
