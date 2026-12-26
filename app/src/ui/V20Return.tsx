import { useEffect, useRef, useState } from 'react';
import { formatFirmware } from '../core/block';
import { type NgRead } from '../core/v20Usb';
import type { WebHidTransport } from '../core/webhid';
import { download, slug } from '../session';
import { withGeneration } from '../usbMetadata';
import { Differences } from './V20Compare';
import type { V20Connection } from './V20Write';
import { messageOf, Modal, Notice } from './shared';

type Report = Awaited<ReturnType<NgRead['compareRestart']>>;

export function V20Return({ source, hid, dirty, close, reopen }: {
  source: V20Connection; hid: WebHidTransport; dirty: boolean; close: () => void; reopen: (next: V20Connection) => void;
}) {
  const [progress, status] = useState('');
  const [error, warn] = useState('');
  const [report, describe] = useState<Report>();
  const [lost, disconnected] = useState(!hid.connected);
  const busy = useRef(false);
  useEffect(() => {
    const unplug = (e: HIDConnectionEvent) => { if (e.device === hid.device) disconnected(true); };
    const guard = (e: BeforeUnloadEvent) => {
      if (busy.current) { e.preventDefault(); e.returnValue = true; }
    };
    navigator.hid.addEventListener('disconnect', unplug);
    window.addEventListener('beforeunload', guard);
    return () => {
      navigator.hid.removeEventListener('disconnect', unplug);
      window.removeEventListener('beforeunload', guard);
    };
  }, [hid]);

  async function check() {
    if (busy.current || lost || report || error) return;
    busy.current = true;
    status('Checking USB details…');
    try {
      const result = await withGeneration(hid, info => source.read.compareRestart(hid, info, status));
      describe(result);
    } catch (e) { warn(messageOf(e)); }
    finally {
      await hid.close();
      busy.current = false; status('');
    }
  }

  const matches = report?.comparisons.every(pair => pair.match);
  return <Modal title="Check after restart" locked={!!progress} wide={!!report} onClose={close}>
    <h3>{hid.name} · Slot {source.read.slot} · {formatFirmware(source.version)}</h3>
    {progress ? <p role="status">{progress}</p> : <>
      {report ? <>
        {source.read.calibration ? <Notice>These are the stored records after reconnecting. {matches ? 'No bytes changed.' : 'Review changes from before calibration.'} Test physical travel and centring before use. A readback alone cannot verify calibration.</Notice> :
          matches ? <Notice kind="ok">All checked records match after reconnecting. Slots {report.comparisons.map(c => c.slot).join(', ')}.</Notice> :
          <Notice kind="warn">Stored settings differ after reconnecting. Compare expected and returned bytes before making changes. Keep your original backup.</Notice>}
        {report.comparisons.filter(c => !c.match).map(c => <details key={c.slot} open={c.slot === source.read.slot}>
          <summary>Slot {c.slot} · Expected → returned</summary>
          <Differences data={c.actual} baseline={c.expected}/>
          <div className="row">
            {(['expected', 'actual'] as const).map(kind => <button className="btn" key={kind} onClick={() =>
              download(slug(hid.name) + '-v20-slot-' + c.slot + '-' + kind + '.bin', c[kind])}>
              Save {kind === 'expected' ? 'expected' : 'returned'} .bin</button>)}
          </div>
        </details>)}
        {dirty ? <Notice>Save or undo your draft edits before replacing this workspace. You can run this check again.</Notice> :
          <p>Opening the new read starts a fresh draft for slot {source.read.slot}. Previous undo history and unit inventory will close.</p>}
      </> : error ? <Notice kind="warn">Could not verify the returned controller. {error}</Notice> :
        <p>Choose the same controller again if prompted. The app checks its identity and reads each affected slot twice. It compares against the last confirmed records, ignoring later edits in this draft.</p>}
      {lost && <Notice kind="warn">Controller disconnected. Close this check and reconnect.</Notice>}
      <div className="actions">
        <button className="btn" onClick={close}>{report || error ? 'Return to draft' : 'Cancel'}</button>
        {report ? <button className="btn primary" disabled={lost || dirty}
          onClick={() => reopen({ device: hid.device, read: report.read, version: source.version })}>Open fresh read</button> :
          !error && <button className="btn primary" disabled={lost} onClick={check}>Verify stored settings</button>}
      </div>
    </>}
  </Modal>;
}
