import { useMemo, useState } from 'react';
import { ArrowRight, CheckCheck, Download, RotateCcw, Usb } from 'lucide-react';
import type { Editor } from '../App';
import { BLOCK_SIZE, cfgEncrypt, transferRefusal } from '../core/block';
import { changesByArea, type Snapshot } from '../core/draft';
import { foreignSigns } from '../core/identity';
import { throttleFamily } from '../core/detents';
import { changedAssignments, reviewIssues } from '../core/review';
import { changedSections, composeSections, DEVICE_SECTIONS, firmwareMask, FULL_SELECTION, SECTION_NAMES } from '../core/sections';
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
  const [selection, select] = useState(FULL_SELECTION);
  const [useMask, setMask] = useState(false);
  const before = session.original;
  const sections = useMemo(() => changedSections(before, ed.block), [before, ed.block]);
  const changed = sections.reduce((bits, n, i) => n ? bits | (1 << i) : bits, 0);
  const active = selection & changed;
  const partial = active !== changed;
  const target = useMemo(() => partial ? composeSections(before, ed.block, active) : ed.block,
    [partial, active, before, ed.block]);
  const mask = useMemo(() => firmwareMask(before, target), [before, target]);
  const canMask = before.length === BLOCK_SIZE && mask > 0 && mask < DEVICE_SECTIONS &&
    (!session.capability?.generation || session.capability.generation.startsWith('XT2'));
  const masked = useMask && canMask;
  const selectedCount = partial ? changesByArea(before, target).reduce((n, g) => n + g.offsets.length, 0) : count;
  const refusal = session.maskPending ? 'Restart and reconnect before the next write.' : transferRefusal(before, target);
  const file = session.source === 'file';
  const device = session.source === 'device';
  const signs = device && selectedCount ? foreignSigns(before, target) : [];
  const issues = selectedCount ? reviewIssues(before, target, throttleFamily(session.productId, session.name)) : [];
  const requiresAck = device && (before.length !== BLOCK_SIZE || partial || masked || signs.length > 0 || issues.length > 0 || snapshot.experimental || snapshot.imported);
  const canWrite = !!selectedCount && !file && !refusal && !drift && (!requiresAck || confirmed);
  const choose = (bits: number) => {
    select(bits); confirm(false); setMask(false);
  };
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
      <h3>{selectedCount} {selectedCount === 1 ? 'byte' : 'bytes'} changed{snapshot.imported && ' · ' + snapshot.imported}</h3>
      {!file && <details className="write-scope">
        <summary>Choose sections {partial && '· ' + sections.filter((_, i) => active & (1 << i)).length + ' selected'}</summary>
        <div className="part-list">{SECTION_NAMES.map((name, i) => sections[i] > 0 &&
          <Toggle key={i} label={name} checked={!!(active & (1 << i))} set={() => choose(selection ^ (1 << i))}/>)}</div>
        <div className="row"><button className="link" onClick={() => choose(FULL_SELECTION)}>Select all</button>
          <button className="link" onClick={() => choose(0)}>Clear selection</button></div>
        {canMask && <Toggle label={'Also request the firmware mask 0x' + hexId(mask, 2) + ' (experimental)'} checked={masked}
          set={v => { confirm(false); setMask(v); }}/>}
        <p className="dim">The app combines selected edits with the stored settings before writing. The optional XT2 mask asks firmware to restrict the same write. Firmware support varies.</p>
      </details>}
      {partial && <Notice>{selectedCount ? 'Only selected changes are shown. Unselected edits will remain in the draft.' : 'Select at least one section to write.'}</Notice>}
      <Diff before={session.original} after={target}/>
      <Issues list={issues}/>
      {refusal && <Notice kind="warn">{refusal}</Notice>}
      {device && <p>Writing replaces all settings and restarts <b>{session.name}</b>. VKB Unleashed saves and verifies a local backup first, then reads the settings back after restart.</p>}
      {requiresAck && <Notice kind="warn">
        {before.length !== BLOCK_SIZE && <p>Legacy writes are experimental. Confirm this device uses a {before.length}-byte profile and keep a backup outside the app.</p>}
        {partial && <p>Settings in different sections can depend on each other. Check the selected mappings and interfaces together.</p>}
        {masked && <p>The firmware mask may be unsupported. If acknowledgement fails, the app stops before transferring the profile.</p>}
        {signs.map(s => <p key={s}>{s}</p>)}
        {snapshot.experimental && <p>Some settings come from the vendor software and have no hardware confirmation. An incorrect value can make the controller unresponsive.</p>}
        {snapshot.imported && <p>Imported profiles can change the device’s keyboard, mouse or USB interfaces. Only use a profile you trust.</p>}
        <Toggle checked={confirmed} set={confirm} label="I reviewed the settings and accept these risks."/>
      </Notice>}
      <div className="actions">
        <button className="btn ghost" onClick={discard}><RotateCcw/>{partial ? 'Discard all edits' : 'Discard changes'}</button>
        <button className="btn" disabled={!selectedCount} onClick={() => download(profileName(session), cfgEncrypt(target))}><Download/>{partial ? 'Export selection' : 'Export .cfg'}</button>
        {!file && <button disabled={!canWrite} className="btn primary" onClick={() => actions.run(
          (p, r) => applyToStick(session, target, p, r, 'manual', masked ? mask : DEVICE_SECTIONS),
          block => actions.replace(block, partial ? 'Selected settings verified. Other edits remain in your draft.' :
            'Written and verified after restart.', partial))}><CheckCheck/>{device ? 'Write to controller' : 'Write to demo'}</button>}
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
