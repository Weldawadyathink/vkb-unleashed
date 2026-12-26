import { useEffect, useRef, useState } from 'react';
import { Download, HardDriveDownload } from 'lucide-react';
import { hasProfileSelector } from '../core/block';
import type { Hand } from '../core/gladiatorPair';
import { macroSupport } from '../core/macros';
import { missingInventory, pairBackupRefusal, pairedBackup } from '../pairedBackup';
import { knownSlots } from '../recovery';
import { download } from '../session';
import { canReadStrings, readMetadata } from '../usbMetadata';
import { messageOf, Modal, Notice, range, Toggle } from './shared';
import type { OpenWorkspace } from './WorkspaceList';

const hands = ['left', 'right'] as const;
const titles = { left: 'Left', right: 'Right' };

export default function PairedBackup({ entries, close }: { entries: Record<Hand, OpenWorkspace>; close: () => void }) {
  const [macros, setMacros] = useState(false);
  const [allowUnknownSlots, setAllow] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof pairedBackup>>>();
  const [progress, show] = useState('');
  const [error, warn] = useState('');
  const active = useRef(false);
  const { left, right } = entries;
  const pair = { left: left.session, right: right.session };
  const missing = hands.filter(side => missingInventory(pair[side]));
  const banks = hands.filter(side => macroSupport(pair[side].original));
  const refusal = left.gone || right.gone ? 'Reconnect both controllers before making a backup.' :
    left.busy || right.busy ? 'Wait for both controllers to finish.' : pairBackupRefusal(pair);
  const busy = !!progress;
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (active.current) { e.preventDefault(); e.returnValue = true; }
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, []);
  async function run(side?: Hand) {
    if (active.current) return;
    active.current = true;
    warn('');
    try {
      if (side) {
        setAllow(false);
        show('Reading ' + side + ' controller details…');
        await readMetadata(pair[side], 'info');
        if (missingInventory(pair[side])) warn(titles[side] + ' · USB details did not include a usable slot list.');
      } else {
        show('Checking both controllers…');
        setResult(await pairedBackup(pair, { macros, allowUnknownSlots }, show));
      }
    } catch (e) { warn((side ? titles[side] + ' · ' : '') + messageOf(e)); }
    finally {
      left.gladiator?.refresh();
      right.gladiator?.refresh();
      active.current = false;
      show('');
    }
  }
  return <Modal title="Back up both sticks" locked={busy} onClose={close}>
    {result ? <>
      <Notice kind="ok">Verified {result.names.length} copies in a library ZIP. No settings were written.</Notice>
      <ul>{result.names.map(name => <li key={name}>{name}</li>)}</ul>
      <p>Open this ZIP from Home to review the copies. Select only the two slot 0 profiles to open them together offline.</p>
      {macros && <p className="dim">Keep this ZIP private. Macros can contain typed text and key sequences.</p>}
      <div className="actions">
        <button className="btn" onClick={close}>Done</button>
        <button className="btn primary" onClick={() => {
          const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
          download((result.demo ? 'demo-' : '') + 'gladiator-pair-backup-' + stamp + '.zip', result.file, 'application/zip');
        }}><Download/>Save library ZIP</button>
      </div>
    </> : <>
      <p>Read the stored profiles on each stick and check them in one library ZIP. This leaves your drafts and game bindings in their workspaces.</p>
      {hands.map(side => {
        const s = pair[side];
        const mask = knownSlots(s);
        return <section className="pair-inventory" key={side}>
          <b>{titles[side]} · #{entries[side].id} · {s.name}</b>
          <div className="spread">
            <span>{mask !== undefined ? 'Reported slots · ' + range(8).filter(n => mask & (1 << n)).join(', ') :
              missingInventory(s) ? 'Slot list unavailable' : 'Primary only'}</span>
            {hasProfileSelector(s.original) && canReadStrings(s) && <button className="btn"
              disabled={busy || entries[side].gone || entries[side].busy} onClick={() => run(side)}>Read {side} inventory</button>}
          </div>
        </section>;
      })}
      {missing.length > 0 && <Toggle disabled={busy} checked={allowUnknownSlots} set={setAllow}
        label={'Include only the primary profile for ' + missing.join(' and ') + ' without a slot list.'}/>}
      {!!banks.length && <Toggle disabled={busy} checked={macros} set={setMacros}
        label={'Include macro banks for ' + banks.join(' and ') + '. Macros can contain typed text.'}/>}
      <p className="dim">Close other controller tools. Reading slots temporarily selects each profile for transfer, then returns to slot 0. The running profile stays active.</p>
      {error && <Notice kind="warn">{error}</Notice>}
      {refusal && !busy && <Notice kind="warn">{refusal}</Notice>}
      {busy && <p role="status">{progress}</p>}
      <div className="actions">
        <button className="btn" disabled={busy} onClick={close}>Cancel</button>
        <button className="btn primary" onClick={() => run()} disabled={busy || !!refusal || !!missing.length && !allowUnknownSlots}>
          <HardDriveDownload/>Read and verify both</button>
      </div>
    </>}
  </Modal>;
}
