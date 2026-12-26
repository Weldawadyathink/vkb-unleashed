import { useEffect, useRef, useState } from 'react';
import { manageOffline, type OfflineAction, type OfflineCopy, type OfflineStatus } from '../offline';
import { messageOf, Modal, Notice } from './shared';

const task = {
  inspect: 'Checking the offline copy…', enable: 'Saving the app files…', remove: 'Removing the offline copy…',
  update: 'Checking for a web update…', repair: 'Downloading the app files again…',
};
const size = (copy: OfflineCopy) => copy.version + ' · ' + copy.files + ' files · ' + (copy.bytes / 1048576).toFixed(1) + ' MB';

export function Offline({ close }: { close: () => void }) {
  const [status, set] = useState<OfflineStatus>();
  const [busy, show] = useState<OfflineAction>();
  const [error, warn] = useState('');
  const [notice, note] = useState('');
  const [confirm, ask] = useState(false);
  const sequence = useRef(0);
  async function run(action: OfflineAction) {
    const id = ++sequence.current;
    show(action); warn(''); note(''); ask(false);
    try {
      const result = await manageOffline(action);
      if (id !== sequence.current) return;
      set(result);
      if (action === 'remove') note('Offline copy removed. Your local library is unchanged.');
      if (action === 'update' && result.active && !result.pending) note('No newer web version found.');
    } catch (e) {
      if (id === sequence.current) warn(messageOf(e));
    } finally { if (id === sequence.current) show(undefined); }
  }
  useEffect(() => { void run('inspect'); return () => { sequence.current++; }; }, []);
  const { active, pending } = status ?? {};
  return <Modal title="Offline web app" onClose={close}>
    <p>Keep this app in your browser to open profiles, run tests and use the editors without a network connection. USB still requires a compatible browser and device permission.</p>
    <p className="dim">Saves the app and its bundled assets only. Your library stays separate. Firmware, desktop downloads and linked guides need their own copies.</p>
    {active && <>
      <Notice kind={active.ready ? 'ok' : 'warn'}>{active.ready ? 'Ready offline' : 'Some app files are missing'} · {size(active)}</Notice>
      {pending && <Notice>A web update is ready · {size(pending)}. Finish all controller operations, save your work and close every VKB Unleashed tab to use the update next time.</Notice>}
      <p className="dim">Open this same address in the same browser. The browser checks for updates online. Updates wait for open tabs to close. Browsers may evict saved files to reclaim space.</p>
    </>}
    {notice && <Notice kind="ok">{notice}</Notice>}
    {error && <Notice kind="warn">{error}</Notice>}
    {busy ? <p role="status">{task[busy]}</p> : confirm ? <>
      <Notice kind="warn">Removing the copy can interrupt other offline tabs. Save your work and connect to the internet before continuing. Profiles and backups will stay in your library.</Notice>
      <div className="actions"><button className="btn" onClick={() => ask(false)}>Keep copy</button>
        <button className="btn risky" onClick={() => run('remove')}>Confirm removal</button></div>
    </> : <div className="row">
      {!status ? <button className="btn" onClick={() => run('inspect')}>Try again</button> :
        !active ? <button className="btn primary" onClick={() => run('enable')}>Save for offline use</button> : <>
          {!active.ready && <button className="btn primary" onClick={() => run('repair')}>Repair copy</button>}
          <button className="btn" onClick={() => run('update')}>Check for web updates</button>
          <button className="link" onClick={() => ask(true)}>Remove offline copy</button>
        </>}
    </div>}
  </Modal>;
}
