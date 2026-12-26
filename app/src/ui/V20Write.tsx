import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Download, Usb } from 'lucide-react';
import { LampTest } from './LampTest';
import type { Lamp } from '../core/lighting';
import { saveBank } from '../core/library';
import type { RunV20Check } from './ControllerCheck';
import type { WorkspaceStatus } from './WorkspaceList';
import type { MacroDraft } from './useMacroDraft';
import { formatFirmware } from '../core/block';
import { createNgArchive } from '../core/v20Archive';
import { backupNg, type NgEntry } from '../core/v20Library';
import { ngReviewIssues } from '../core/v20Review';
import { ngWritePlan } from '../core/v20Areas';
import { type NgActivation, type NgRead } from '../core/v20Usb';
import { grantedSticks, openGranted, requestStick, type WebHidTransport } from '../core/webhid';
import { download, slug } from '../session';
import { withGeneration } from '../usbMetadata';
import type { V20GameRun } from '../v20Games';
import { V20Running } from './V20Running';
import { V20Calibration } from './V20Calibration';
import { V20Return } from './V20Return';
import { ToolBoundary } from './ToolBoundary';
import { Issues, messageOf, Modal, Notice, Toggle } from './shared';

const ReadBank = lazy(() => import('./MacroFiles').then(m => ({ default: m.ReadBankDialog })));
const WriteBank = lazy(() => import('./MacroFiles').then(m => ({ default: m.WriteBankDialog })));
const V20Check = lazy(() => import('./ControllerCheck').then(m => ({ default: m.V20Check })));
const V20Games = lazy(() => import('./V20Games').then(m => ({ default: m.V20Games })));
const DeviceTester = lazy(() => import('./Tester').then(m => ({ default: m.DeviceTester })));
export type V20Connection = { device: HIDDevice; version: number; read: NgRead };
const byteCount = (count: number) => count + ' changed byte' + (count === 1 ? '' : 's');
type Review = ReturnType<typeof ngWritePlan> & { hid: WebHidTransport; target: Uint8Array; issues: string[] };

export function V20Write({ id, report, visible, home, source, lamp, closeLamp, bank, macros, watchHere, watch, setWatch, draft, original, changed, dirty, saved, reopen, children }: {
  visible: boolean; home: () => void;
  id: number; report: (id: number, status: Omit<WorkspaceStatus, 'session'>) => void;
  lamp?: Lamp; closeLamp: () => void;
  bank: MacroDraft; macros: boolean;
  watchHere?: 'axes' | 'buttons'; watch?: WebHidTransport; setWatch: (hid?: WebHidTransport) => void;
  dirty: boolean; reopen: (next: V20Connection) => void;
  source: V20Connection; draft: Uint8Array; original: Uint8Array; changed: boolean; saved: () => void; children: ReactNode;
}) {
  const { device, version, read } = source;
  const [review, show] = useState<Review>();
  const [testing, test] = useState(false);
  const [checking, showCheck] = useState(false);
  const [gaming, games] = useState<WebHidTransport>();
  const [running, profiles] = useState<WebHidTransport>();
  const [observed, reportSlot] = useState<number>();
  const [backup, offer] = useState<WebHidTransport>();
  const [calibration, calibrate] = useState<WebHidTransport>();
  const [cancelled, reportCancel] = useState(false);
  const [restart, promptRestart] = useState<WebHidTransport>();
  const [returned, inspect] = useState<WebHidTransport>();
  const [requested, sent] = useState(false);
  const [archive, store] = useState<{ bytes: Uint8Array; includesBank: boolean; bankSaved: boolean }>();
  const [includeBank, selectBank] = useState(false);
  const [text, type] = useState('');
  const [risk, accept] = useState(false);
  const [progress, status] = useState('');
  const [macroMessage, notify] = useState('');
  const [lightError, warnLight] = useState('');
  const [error, warn] = useState('');
  const [lost, disconnected] = useState(false);
  const [verified, finish] = useState(false);
  const [copies, keep] = useState<NgEntry[]>([]);
  const working = !!progress;
  useEffect(() => report(id, { busy: working, gone: lost }), [id, report, working, lost]);
  const mounted = useRef(true);
  const busy = useRef(false);
  const handle = useRef<WebHidTransport>();
  const calibrationReason = read.calibrationRefusal({ productId: device.productId, name: device.productName });
  const phrase = review?.global ? 'WRITE SHARED' : 'WRITE ' + read.slot;

  useEffect(() => {
    mounted.current = true;
    const lost = (e: HIDConnectionEvent) => { if (e.device === device) disconnected(true); };
    navigator.hid.addEventListener('disconnect', lost);
    const guard = (e: BeforeUnloadEvent) => {
      if (busy.current) { e.preventDefault(); e.returnValue = true; }
    };
    window.addEventListener('beforeunload', guard);
    return () => {
      mounted.current = false;
      window.removeEventListener('beforeunload', guard);
      navigator.hid.removeEventListener('disconnect', lost);
      if (!busy.current) void handle.current?.close();
    };
  }, [device]);

  useEffect(() => watch && read.observeRunning(watch), [watch, read]);

  useEffect(() => {
    if (watch && (lost || !watchHere)) void stopWatch();
  }, [watch, lost, watchHere]);

  async function stopWatch() {
    if (!watch || busy.current) return;
    busy.current = true;
    status('Closing live inputs…');
    try { await release(); }
    finally { setWatch(undefined); status(''); busy.current = false; }
  }

  async function release() {
    await handle.current?.close();
    handle.current = undefined;
    show(undefined); games(undefined); profiles(undefined); reportSlot(undefined); offer(undefined); promptRestart(undefined); inspect(undefined); calibrate(undefined);
  }

  async function cancel() {
    if (busy.current) return;
    busy.current = true;
    try { await release(); }
    finally { busy.current = false; }
  }

  async function openOriginal() {
    const matches = (await grantedSticks()).filter(d => d.productId === device.productId);
    if (matches.length !== 1 || matches[0] !== device) throw new Error('Reconnect just the original controller and read it again.');
    return handle.current = await openGranted(device);
  }

  async function sendLights(lights: Lamp[], done: () => void) {
    if (!lamp || watch || busy.current || lost || !mounted.current) return;
    busy.current = true;
    warnLight(''); status('Checking USB access…');
    try {
      const hid = await openOriginal();
      if (!mounted.current || !hid.connected) throw new Error('USB disconnected before the test.');
      await withGeneration(hid, info => read.testLights(hid, info, lights, status));
      done();
    } catch (e) { warnLight(messageOf(e)); }
    finally {
      await release();
      status(''); busy.current = false;
    }
  }

  async function transferBank(mode: 'read' | 'write', keepDraft = false) {
    if (busy.current || !macros || lost || read.macroRefusal) return;
    const before = bank.device;
    if (mode === 'write' && (!before || !bank.different)) return;
    busy.current = true;
    bank.show(undefined); notify(''); warn(''); status('Checking USB access…');
    try {
      const hid = await openOriginal();
      if (!mounted.current) return;
      const bytes = await withGeneration(hid, info => mode === 'read'
        ? read.readMacros(hid, info, status)
        : read.writeMacros(hid, info, before!, bank.block, async (file, unit) => {
          await saveBank({ name: device.productName, unit }, file, 'Before V20 macro write · ' + new Date().toLocaleString(), true);
        }, status));
      bank.read(bytes, keepDraft);
      notify(mode === 'write' ? 'Macro bank written and verified byte for byte.' :
        keepDraft ? 'Controller bank read. Editor contents kept.' : 'Read and verified the V20 macro bank.');
    } catch (e) {
      bank.clearBaseline();
      warn(messageOf(e));
    } finally {
      await release();
      status(''); busy.current = false;
    }
  }

  async function prepare(action: 'watch' | 'games' | 'profile' | 'backup' | 'write' | 'restart' | 'calibrate') {
    if (action === 'games' && (changed || bank.dirty || read.switchRefusal || !window.unleashed?.usbStrings)) return;
    if (action === 'calibrate' && (changed || bank.dirty || calibrationReason)) return;
    if (busy.current || lost || (action === 'restart' ? !read.canRestart : read.attempted)) return;
    busy.current = true;
    warn(''); reportCancel(false); status('Checking USB access…'); type(''); accept(false);
    try {
      const target = draft.slice();
      const plan = action !== 'write' ? undefined : { ...ngWritePlan(original, target), issues: ngReviewIssues(original, target) };
      const hid = await openOriginal();
      if (!mounted.current || !hid.connected) await release();
      else if (action === 'watch') setWatch(hid);
      else if (plan) show({ hid, target, ...plan });
      else if (action === 'games') games(hid);
      else if (action === 'profile') profiles(hid);
      else if (action === 'restart') promptRestart(hid);
      else if (action === 'calibrate') calibrate(hid);
      else { selectBank(false); offer(hid); }
    } catch (e) { warn(messageOf(e)); }
    finally { status(''); busy.current = false; }
  }

  const runCheck: RunV20Check = async operation => {
    if (!checking || busy.current || lost || read.attempted || !mounted.current)
      throw new Error('Read the controller again before checking.');
    busy.current = true;
    status('Checking USB access…');
    try {
      const hid = await openOriginal();
      if (!mounted.current || !hid.connected) throw new Error('USB disconnected before the check.');
      return await withGeneration(hid, info => operation(hid, info, status));
    } finally {
      await release();
      status(''); busy.current = false;
    }
  };

  const runGame: V20GameRun = async operation => {
    if (!gaming || busy.current || lost || !gaming.connected || read.attempted || changed || bank.dirty || !mounted.current)
      throw new Error('Reconnect the controller and start detection again with a clean draft.');
    busy.current = true;
    status('Checking USB details…');
    try {
      return await withGeneration(gaming, info => operation(gaming, info, status));
    } finally { status(''); busy.current = false; }
  };

  async function checkRunning(action?: NgActivation) {
    if (!running || busy.current || lost || read.attempted) return;
    busy.current = true;
    warn(''); reportSlot(undefined); status('Checking USB details…');
    try {
      const slot = await withGeneration(running, info => read.runningProfile(running, info, status, action));
      reportSlot(slot);
    } catch (e) { warn(messageOf(e)); }
    finally { status(''); busy.current = false; }
  }

  async function restartDevice() {
    if (!restart || busy.current || lost || !read.canRestart || !risk) return;
    busy.current = true;
    status('Checking USB details…');
    try {
      await withGeneration(restart, info => read.restart(restart, info, status));
      sent(true);
    } catch (e) {
      warn((read.canRestart ? 'No restart command was sent. ' : 'Restart delivery is uncertain. Check after reconnecting. ') + messageOf(e));
    } finally {
      await release();
      status(''); busy.current = false;
    }
  }

  async function reconnect() {
    if (!lost || !read.canCompare || busy.current) return;
    busy.current = true;
    warn(''); status('Choose the returning controller…');
    try {
      const hid = await requestStick();
      if (!hid) return;
      handle.current = hid;
      if (!mounted.current) await release();
      else if (hid.productId !== device.productId) {
        await release();
        warn('A different USB product was selected. Choose the original model.');
      } else inspect(hid);
    } catch (e) { warn(messageOf(e)); }
    finally { status(''); busy.current = false; }
  }

  async function readAll() {
    if (!backup || busy.current || lost || read.attempted) return;
    busy.current = true;
    status('Check the USB generation on this controller…');
    store(undefined); keep([]);
    try {
      const { copies: raw, macros: shared, unit } = await withGeneration(backup, async info => includeBank
        ? read.backupWithMacros(backup, info, status)
        : { copies: await read.backupAll(backup, info, status), macros: undefined, unit: undefined });
      if (!mounted.current) return;
      status('Preparing the V20 backup ZIP…');
      const bytes = await createNgArchive(raw, version, shared);
      status('Verifying local backups…');
      const problems: string[] = [];
      let bankSaved = false;
      try { keep(await backupNg(device.productName, version, raw, read)); }
      catch (e) { problems.push('The local slot copies could not be verified. ' + messageOf(e)); }
      if (shared) {
        try {
          await saveBank({ name: device.productName, unit }, shared, 'V20 backup · ' + new Date().toLocaleString(), true);
          bankSaved = true;
        } catch (e) { problems.push('The local macro copy could not be verified. ' + messageOf(e)); }
      }
      store({ bytes, includesBank: !!shared, bankSaved });
      if (problems.length) warn(problems.join(' ') + ' Save the ZIP before closing.');
    } catch (e) { warn('Could not back up the controller. ' + messageOf(e)); }
    finally {
      await release();
      status(''); busy.current = false;
    }
  }

  const ready = !!review && risk && text === phrase && !lost && !read.attempted;
  async function write() {
    if (!review || !ready || busy.current) return;
    busy.current = true;
    status('Check the USB generation on this controller…');
    try {
      await withGeneration(review.hid, info => read.write(review.hid, info, review.target, async raw => {
        const entries = await backupNg(device.productName, version, raw, read);
        keep(entries);
        if (!mounted.current || !review.hid.connected) throw new Error('USB disconnected after the backup.');
      }, status));
      finish(true); saved();
    } catch (e) { warn((read.attempted ? '' : 'No configuration write was sent. ') + messageOf(e)); }
    finally {
      await release();
      status(''); busy.current = false;
    }
  }

  if (watch) return <div className="spread ng-source">
    <div><b>Watching {watchHere ?? 'inputs'}</b>
      <p className="dim">Live values follow the running profile. Draft edits stay local. Stop watching to use other USB tools.</p>
    </div>
    <button className="btn" disabled={!!progress} onClick={stopWatch}>{progress || 'Stop watching'}</button>
  </div>;

  return <>
    <div className="spread ng-source">
      <div><b>USB read · {formatFirmware(version)}</b>
        <p className="dim">{read.canCompare && lost ? 'USB disconnected. Wait for the controller to return, then check the stored settings.' :
          requested ? 'Waiting for a USB disconnect. If necessary, restart the controller manually.' :
          read.attempted ? 'Read again to start another device edit.' :
          lost ? 'Controller disconnected. Export your draft and read the controller again.' :
          read.writeRefusal || 'Only this controller and slot are eligible. Keep a raw .bin of the original.'}</p></div>
      <div className="row">
        <button className="btn" disabled={!!progress} onClick={() =>
          download(slug(device.productName) + '-v20-slot-' + read.slot + '-original.bin', original)}><Download/>Original .bin</button>
        {!lost && <button className="btn" disabled={!!progress} onClick={() => test(true)}>Test inputs</button>}
        {watchHere && !lost && !read.attempted &&
          <button className="btn" disabled={!!progress} onClick={() => prepare('watch')}>Watch {watchHere}</button>}
        {!read.refusal && !lost && !read.attempted && <>
          <button className="btn" disabled={!!progress} onClick={() => showCheck(true)}>Controller check</button>
          <button className="btn" disabled={!!progress} onClick={() => prepare('backup')}>Back up all slots</button>
        </>}
        {!read.refusal && !lost && !read.attempted && read.slots.length > 1 &&
          <button className="btn" disabled={!!progress} onClick={() => prepare('profile')}>Running profile</button>}
        {window.unleashed?.usbStrings && !read.switchRefusal && !lost &&
          <button className="btn" disabled={!!progress || changed || bank.dirty} title={bank.dirty ? 'Save your macros first.' : changed ? 'Start from an unchanged controller read.' : undefined}
            onClick={() => prepare('games')}>Game profiles</button>}
        {!calibrationReason && !lost && !read.attempted && <button className="btn" disabled={!!progress || changed || bank.dirty}
          title={bank.dirty ? 'Save your macros first.' : changed ? 'Begin with the original read before making edits.' : undefined}
          onClick={() => prepare('calibrate')}>Calibrate axes</button>}
        {read.canRestart && !lost && <button className="btn" disabled={!!progress} onClick={() => prepare('restart')}>Restart controller</button>}
        {read.canCompare && lost && <button className="btn primary" disabled={!!progress} onClick={reconnect}>Check after restart</button>}
        {!read.writeRefusal && !lost && !read.attempted && <button className="btn primary"
          disabled={!changed || !!progress} onClick={() => prepare('write')}><Usb/>Review write</button>}
      </div>
    </div>
    {lamp && <Modal title="Test V20 lights" wide locked={!!progress} onClose={() => {
      if (busy.current) return;
      warnLight(''); closeLamp();
    }}>
      <p>Send colors to {device.productName}. The light test applies to the hardware regardless of which profile is running.
        Check the address before sending. There is no visual confirmation from the controller.</p>
      <LampTest block={draft} initial={lamp} send={sendLights} disabled={!!progress || lost || !!read.lightRefusal}/>
      {progress && <p role="status">{progress}</p>}
      {(lost || read.lightRefusal || lightError) &&
        <Notice kind="warn">{lost ? 'Controller disconnected. Read it again before testing.' : read.lightRefusal || lightError}</Notice>}
    </Modal>}
    {macros && !lost && !read.attempted && (read.macroRefusal ?
      <p className="dim">{read.macroRefusal}</p> :
      <div className="row">
        <button className="btn" disabled={!!progress} onClick={() => { notify(''); bank.show('read'); }}><Usb/>{bank.device ? 'Read macros again' : 'Read macros'}</button>
        <button className="btn" disabled={!!progress || !bank.device || !bank.different}
          onClick={() => { notify(''); bank.show('write'); }}>Review macro write</button>
        <small>The macro bank is separate from profile files and shared by all slots.</small>
      </div>)}
    {macros && (bank.dialog === 'read' || bank.dialog === 'write') && <ToolBoundary close={() => bank.show(undefined)}>
      <Suspense fallback={<Modal title="Controller macros" onClose={() => bank.show(undefined)}>Opening macros…</Modal>}>
        {bank.dialog === 'read' ?
          <ReadBank bank={bank} shared session={{ name: device.productName, source: 'device', original }} close={() => bank.show(undefined)}
            disabled={lost} read={keep => transferBank('read', keep)}/> :
          bank.device && <WriteBank bank={bank} shared before={bank.device} session={{ name: device.productName, source: 'device', original }}
            close={() => bank.show(undefined)} disabled={lost} write={() => transferBank('write')}/>}
      </Suspense>
    </ToolBoundary>}
    {macros && macroMessage && <Notice kind="ok">{macroMessage} <button className="link" onClick={() => notify('')}>Dismiss</button></Notice>}
    {testing && <ToolBoundary><Suspense fallback={<Modal title="Test controller inputs" onClose={() => test(false)}><p>Opening tester…</p></Modal>}>
      <DeviceTester device={device} close={() => test(false)}/>
    </Suspense></ToolBoundary>}
    {archive && !progress && <div className="row">
      <button className="btn" onClick={() => download(slug(device.productName) + '-v20-backup.zip', archive.bytes, 'application/zip')}>
        <Download/>Save V20 backup ZIP</button>
      <small>Original slots {read.slots.join(', ')} · {archive.includesBank ? 'Includes macros.mcr' : 'Slots only'} · Keep this copy private.</small>
      {archive.bankSaved && <small>Shared bank saved to Macro files.</small>}
    </div>}
    {!read.writeRefusal && !lost && !read.attempted && calibrationReason && <p className="dim">{calibrationReason}</p>}
    {cancelled && <Notice kind="ok">Calibration cancelled. Both records match the original read.</Notice>}
    {read.calibration === 'finished' && !calibration && <Notice>The finish request was sent. Wait for the controller to return, then check the stored records and test axis travel. If it stays connected, follow your model’s restart instructions before checking.</Notice>}
    {verified && <Notice kind="ok">Both records matched the draft immediately after writing. Check again after restarting to confirm persistence. The app did not activate another slot.</Notice>}
    {error && !running && <Notice kind="warn">{error}</Notice>}
    {!!copies.length && !progress && <p className="dim">Original records saved to the V20 library for {copies.length === 1 ? 'slot' : 'slots'} {copies.map(c => c.slot).join(', ')}.</p>}
    {checking ? <ToolBoundary close={() => showCheck(false)}>
      <Suspense fallback={<Modal title="V20 controller check" onClose={() => showCheck(false)}>Opening checks…</Modal>}>
        <V20Check read={read} run={runCheck} progress={progress} lost={lost} close={() => showCheck(false)}/>
      </Suspense>
    </ToolBoundary> : gaming ? <ToolBoundary close={cancel}>
      <Suspense fallback={<Modal title="V20 game profiles" onClose={cancel}><p>Opening game detection…</p></Modal>}>
        <V20Games read={read} run={runGame} progress={progress} lost={lost} close={cancel}
          id={id} update={report} visible={visible} home={home}/>
      </Suspense>
    </ToolBoundary> : running ? <V20Running name={device.productName} read={read} observed={observed} progress={progress}
      error={error} lost={lost} run={checkRunning} close={() => { warn(''); void cancel(); }}/> :
      calibration ? <V20Calibration source={source} hid={calibration} close={cancel} done={(entries, problem, wasCancelled) => {
      keep(entries); warn(problem); reportCancel(wasCancelled); void cancel();
    }}/> : returned ? <V20Return source={source} hid={returned} close={cancel} reopen={reopen} dirty={dirty}/> :
      restart ? <Modal title="Restart V20 controller" locked={!!progress} onClose={cancel}>
        {progress ? <p role="status">{progress}</p> : <>
          <h3>{device.productName} · {formatFirmware(version)}</h3>
          <Notice kind="warn">Experimental. A restart interrupts controller input and can activate stored settings. Stop games and close other controller utilities first.</Notice>
          <p>The app will check the unit and stored records, then request a restart. Your draft stays open. No draft changes will be written. Choose the controller again after it returns to verify the records.</p>
          <Toggle label="I am ready to interrupt controller input." checked={risk} set={accept}/>
          {lost && <Notice kind="warn">USB disconnected. Read the controller again.</Notice>}
          <div className="actions">
            <button className="btn" onClick={cancel}>Cancel</button>
            <button className="btn risky" disabled={!risk || lost} onClick={restartDevice}>Restart now</button>
          </div>
        </>}
      </Modal> : backup ? <Modal title="Back up all V20 slots" locked={!!progress} onClose={cancel}>
      {progress ? <p role="status">{progress}</p> : <>
        <p>Read the controller and slots <b>{read.slots.join(', ')}</b> twice, save verified originals to the local V20 library and prepare a ZIP. Your draft stays as it is.</p>
        <p>The app temporarily selects each slot for transfer. It does not write or activate profiles. Leave the device connected and close other controller software.</p>
        {read.macroRefusal ? <p className="dim">Slots only. {read.macroRefusal}</p> : <>
          <Toggle checked={includeBank} set={selectBank} label="Include the shared macro bank"/>
          {includeBank && <p>Read the controller’s bank twice and save it to Macro files and the ZIP. The bank may include keyboard shortcuts and personal text. Your macro draft stays unchanged.</p>}
        </>}
        <Notice>The ZIP contains raw settings, including any calibration and personal mappings. Imported ZIPs open offline for comparison.</Notice>
        {lost && <Notice kind="warn">Controller disconnected. Read it again.</Notice>}
        <div className="actions">
          <button className="btn" onClick={cancel}>Cancel</button>
          <button className="btn primary" disabled={lost} onClick={readAll}>Read all slots</button>
        </div>
      </>}
    </Modal> : review ? <Modal title="Review V20 write" wide locked={!!progress} onClose={cancel}>
      <h3>{device.productName} · Slot {read.slot} · {formatFirmware(version)}</h3>
      {progress ? <p role="status">{progress}</p> : <>
        <Notice kind="warn">Experimental write. No physical V20 device has been verified. A failed transfer may leave the controller unusable. Close other controller software and keep USB connected.</Notice>
        <div>
          <p><b>Shared controller settings</b> · {review.global ? byteCount(review.global) + '. Affects every slot.' : 'Unchanged. Skipped.'}</p>
          <p><b>Profile {read.slot}</b> · {review.profile ? byteCount(review.profile) + '.' : 'Unchanged. Skipped.'}</p>
        </div>
        {review.global > 0 && review.profile > 0 && <Notice kind="warn">Two separate writes are needed. If the second fails, shared settings may already have changed.</Notice>}
        {!!(review.target[0x17] & original[0x17] & 1) && <Notice kind="warn">Check system commands. They can sleep or power off the computer.</Notice>}
        <Issues list={review.issues}/>
        <details><summary>Inspect settings and byte changes</summary>{children}</details>
        <p>The app will check the device, save and verify a local backup for {review.global ? 'all occupied slots (' + read.slots.join(', ') + ')' : 'slot ' + read.slot}, then write and read back the result. Choose this controller again if prompted.</p>
        <Toggle label="I have a separate original copy and understand the risk." checked={risk} set={accept}/>
        <label className="stack">Type {phrase} to confirm<input type="text" autoComplete="off" spellCheck={false}
          value={text} onChange={e => type(e.target.value)}/></label>
        {lost && <Notice kind="warn">The device disconnected. Close this review and read it again.</Notice>}
        <div className="actions">
          <button className="btn" onClick={cancel}>Cancel</button>
          <button className="btn risky" disabled={!ready} onClick={write}>Write and verify</button>
        </div>
      </>}
    </Modal> : progress && <Modal title="Connecting to controller" locked onClose={() => {}}><p role="status">{progress}</p></Modal>}
  </>;
}
