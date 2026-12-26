import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Download, Usb } from 'lucide-react';
import { formatFirmware } from '../core/block';
import { backupNg, type NgEntry } from '../core/v20Library';
import { ngReviewIssues } from '../core/v20Review';
import { ngWritePlan } from '../core/v20Areas';
import { type NgRead } from '../core/v20Usb';
import { grantedSticks, openGranted, type WebHidTransport } from '../core/webhid';
import { download, slug } from '../session';
import { withGeneration } from '../usbMetadata';
import { Issues, messageOf, Modal, Notice, Toggle } from './shared';

export type V20Connection = { device: HIDDevice; version: number; read: NgRead };
const byteCount = (count: number) => count + ' changed byte' + (count === 1 ? '' : 's');
type Review = ReturnType<typeof ngWritePlan> & { hid: WebHidTransport; target: Uint8Array; issues: string[] };

export function V20Write({ source, draft, original, changed, saved, children }: {
  source: V20Connection; draft: Uint8Array; original: Uint8Array; changed: boolean; saved: () => void; children: ReactNode;
}) {
  const { device, version, read } = source;
  const [review, show] = useState<Review>();
  const [text, type] = useState('');
  const [risk, accept] = useState(false);
  const [progress, status] = useState('');
  const [error, warn] = useState('');
  const [lost, disconnected] = useState(false);
  const [verified, finish] = useState(false);
  const [copies, keep] = useState<NgEntry[]>([]);
  const mounted = useRef(true);
  const busy = useRef(false);
  const handle = useRef<WebHidTransport>();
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

  async function release() {
    await handle.current?.close();
    handle.current = undefined;
    show(undefined);
  }

  async function cancel() {
    if (busy.current) return;
    busy.current = true;
    try { await release(); }
    finally { busy.current = false; }
  }

  async function prepare() {
    if (busy.current || read.attempted || lost) return;
    busy.current = true;
    warn(''); status('Checking USB access…'); type(''); accept(false);
    try {
      const target = draft.slice();
      const plan = ngWritePlan(original, target);
      const issues = ngReviewIssues(original, target);
      const matches = (await grantedSticks()).filter(d => d.productId === device.productId);
      if (matches.length !== 1 || matches[0] !== device) throw new Error('Reconnect just the original controller and read it again.');
      const hid = handle.current = await openGranted(device);
      if (!mounted.current) await release();
      else show({ hid, target, issues, ...plan });
    } catch (e) { warn(messageOf(e)); }
    finally { status(''); busy.current = false; }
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

  return <>
    <div className="spread ng-source">
      <div><b>USB read · {formatFirmware(version)}</b>
        <p className="dim">{read.attempted ? 'Read again to start another device edit.' :
          lost ? 'Controller disconnected. Export your draft and read the controller again.' :
          read.refusal || 'Only this controller and slot are eligible. Keep a raw .bin of the original.'}</p></div>
      <div className="row">
        <button className="btn" disabled={!!progress} onClick={() =>
          download(slug(device.productName) + '-v20-slot-' + read.slot + '-original.bin', original)}><Download/>Original .bin</button>
        {!read.refusal && !lost && !read.attempted && <button className="btn primary"
          disabled={!changed || !!progress} onClick={prepare}><Usb/>Review write</button>}
      </div>
    </div>
    {verified && <Notice kind="ok">Both records matched the draft immediately after writing. Restart the controller manually, then read it again to check persistence. The app did not activate another slot.</Notice>}
    {error && <Notice kind="warn">{error}</Notice>}
    {!!copies.length && !progress && <p className="dim">Original records saved to the V20 library for {copies.length === 1 ? 'slot' : 'slots'} {copies.map(c => c.slot).join(', ')}.</p>}
    {review ? <Modal title="Review V20 write" wide locked={!!progress} onClose={cancel}>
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
    </Modal> : progress && <Modal title="Review V20 write" locked onClose={() => {}}><p role="status">{progress}</p></Modal>}
  </>;
}
