import { useState } from 'react';
import { ArrowRight, CheckCheck, Download, RotateCcw, Usb } from 'lucide-react';
import type { Editor } from '../App';
import { cfgEncrypt, transferRefusal } from '../core/block';
import { changesByArea, type Snapshot } from '../core/draft';
import { foreignSigns } from '../core/identity';
import { throttleFamily } from '../core/detents';
import { changedAssignments, reviewIssues } from '../core/review';
import { applyToStick, checkStick, download, pickAgain, profileName, sameConfig, type Session } from '../session';
import { hexId, Issues, Modal, Notice, Toggle } from './shared';
import type { DeviceActions } from './operations';

export function Diff({ before, after }: { before: Uint8Array; after: Uint8Array }) {
  const groups = changesByArea(before, after);
  const assignments = changedAssignments(before, after);
  return <div className="diff-list">
    {!!assignments.length && <details open={assignments.length <= 8}>
      <summary>Button assignments <code>{assignments.length}</code></summary>
      {assignments.map(row => <div className="assignment-diff" key={row.n}>
        <code>{row.n}</code><span>{row.from}</span><ArrowRight size={14}/><b>{row.to}</b>
      </div>)}
    </details>}
    {groups.map(g => <details key={g.start}>
      <summary>{g.name} <code>{g.offsets.length} B</code></summary>
      <div className="diff-grid">
        {g.offsets.map(i => <span key={i}><code>0x{hexId(i, 3)}</code> {hexId(before[i], 2)} <ArrowRight size={13}/> <b>{hexId(after[i], 2)}</b></span>)}
      </div>
    </details>)}
  </div>;
}

export function Changes({ session, ed, snapshot, actions, close, discard, count }: {
  session: Session; ed: Editor; snapshot: Snapshot; actions: DeviceActions; close: () => void; discard: () => void; count: number;
}) {
  const [confirmed, confirm] = useState(false);
  const [drift, setDrift] = useState<Uint8Array | null>(null);
  const [checked, setChecked] = useState(false);
  const refusal = transferRefusal(session.original, ed.block);
  const file = session.source === 'file';
  const device = session.source === 'device';
  const signs = device && count ? foreignSigns(session.original, ed.block) : [];
  const issues = count ? reviewIssues(session.original, ed.block, throttleFamily(session.productId, session.name)) : [];
  const requiresAck = device && (signs.length > 0 || issues.length > 0 || snapshot.experimental || snapshot.imported);
  const canWrite = !!count && !file && !refusal && !drift && (!requiresAck || confirmed);
  const check = (repick: boolean) => actions.run(async () => {
    const candidate = repick ? await pickAgain(session) : undefined;
    if (candidate === null) throw new Error('No controller selected.');
    return checkStick(session, candidate);
  }, ({ stored }) => {
    setDrift(sameConfig(stored, session.original) ? null : stored);
    setChecked(true);
  });

  return <Modal title={count ? 'Review changes' : 'Controller settings'} onClose={close} wide>
    {session.source === 'demo' && <Notice>Demo mode. All writes go to the simulated controller.</Notice>}
    {file && <Notice>This is an offline profile. Save a copy or export your changes.</Notice>}
    {count > 0 && <>
      <h3>{count} {count === 1 ? 'byte' : 'bytes'} changed{snapshot.imported && ' · ' + snapshot.imported}</h3>
      <Diff before={session.original} after={ed.block}/>
      <Issues list={issues}/>
      {refusal && <Notice kind="warn">{refusal}</Notice>}
      {device && <p>Writing replaces all settings and restarts <b>{session.name}</b>. VKB Unleashed saves and verifies a local backup first, then reads the settings back after restart.</p>}
      {requiresAck && <Notice kind="warn">
        {signs.map(s => <p key={s}>{s}</p>)}
        {snapshot.experimental && <p>Some settings come from the vendor software and have no hardware confirmation. An incorrect value can make the controller unresponsive.</p>}
        {snapshot.imported && <p>Imported profiles can change the device’s keyboard, mouse or USB interfaces. Only use a profile you trust.</p>}
        <Toggle checked={confirmed} set={confirm} label="I reviewed the settings and accept these risks."/>
      </Notice>}
      <div className="actions">
        <button className="btn ghost" onClick={discard}><RotateCcw/>Discard changes</button>
        <button className="btn" onClick={() => download(profileName(session), cfgEncrypt(ed.block))}><Download/>Export .cfg</button>
        {!file && <button disabled={!canWrite} className="btn primary" onClick={() => actions.run((p, r) => applyToStick(session, ed.block, p, r),
          block => actions.replace(block, 'Written and verified after restart.'))}><CheckCheck/>{device ? 'Write to controller' : 'Write to demo'}</button>}
      </div>
    </>}
    {!file && <>
      <h3>Check stored settings</h3>
      <p className="dim">Compare what’s on the device now with the last read. Edits stay in the workspace.</p>
      {drift ? <>
        <Notice kind="warn">Settings have changed outside this workspace. Loading the controller’s copy discards your edits.</Notice>
        <Diff before={session.original} after={drift}/>
        <button className="btn" onClick={() => actions.replace(drift, 'Loaded the current controller settings.')}>Load controller settings</button>
      </> : checked && <Notice kind="ok">The controller matches the last read.</Notice>}
      <div className="row">
        <button className="btn" onClick={() => check(false)}>Check now</button>
        {device && <button className="btn" onClick={() => check(true)}><Usb/>Reconnect</button>}
      </div>
    </>}
  </Modal>;
}
