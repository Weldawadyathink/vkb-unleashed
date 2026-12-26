import { detentWriteRefusal } from '../core/detentGuard';
import { useMemo, useState } from 'react';
import { CheckCheck, Download, RotateCcw, Usb } from 'lucide-react';
import type { Editor } from '../App';
import { BLOCK_SIZE, cfgEncrypt, descriptorSize, hasProfileSelector, transferRefusal } from '../core/block';
import { changesByArea, type Snapshot } from '../core/draft';
import { foreignSigns } from '../core/identity';
import { detentLayout } from '../core/detents';
import { reviewIssues } from '../core/review';
import { WebHidTransport } from '../core/webhid';
import { changedSections, composeSections, DEVICE_SECTIONS, firmwareMask, FULL_SELECTION, SECTION_NAMES } from '../core/sections';
import { applyToStick, checkPrimary, checkStick, download, pendingOperation, pickAgain, profileName, sameConfig, type Session } from '../session';
import { hexId, Issues, Modal, Notice, Toggle } from './shared';
import { Diff } from './Diff';
import type { DeviceActions } from './operations';

export function Changes({ session, ed, snapshot, actions, close, discard, count }: {
  session: Session; ed: Editor; snapshot: Snapshot; actions: DeviceActions; close: () => void; discard: () => void; count: number;
}) {
  const [confirmed, confirm] = useState(false);
  const [drift, setDrift] = useState<Uint8Array | null>(null);
  const [checked, setChecked] = useState<'current' | 'primary' | 'different' | 'failed'>();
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
    (!session.capability?.generation || descriptorSize(session.capability.generation) === BLOCK_SIZE);
  const masked = useMask && canMask;
  const selectedCount = partial ? changesByArea(before, target).reduce((n, g) => n + g.offsets.length, 0) : count;
  const refusal = pendingOperation(session) || transferRefusal(before, target) || detentWriteRefusal(session.productId, before, target);
  const file = session.source === 'file';
  const device = session.source === 'device';
  const signs = device && selectedCount ? foreignSigns(before, target) : [];
  const issues = selectedCount ? reviewIssues(before, target, session.offlineDetents ?? detentLayout(session.productId, session.name)) : [];
  const requiresAck = device && (before.length !== BLOCK_SIZE || partial || masked || signs.length > 0 || issues.length > 0 || snapshot.experimental || snapshot.imported);
  const disconnected = session.transport instanceof WebHidTransport && !session.transport.connected;
  const canWrite = !!selectedCount && !file && !disconnected && !refusal && !drift && checked !== 'failed' && (!requiresAck || confirmed);
  const choose = (bits: number) => {
    select(bits); confirm(false); setMask(false);
  };
  const primary = !file && hasProfileSelector(before);
  const check = (mode: 'current' | 'reconnect' | 'primary') => actions.run(async () => {
    setChecked(undefined); setDrift(null);
    if (mode === 'primary') return checkPrimary(session);
    const candidate = mode === 'reconnect' ? await pickAgain(session) : undefined;
    if (candidate === null) throw new Error('No controller selected.');
    const result = await checkStick(session, candidate);
    return { stored: result.stored, differentSelection: false };
  }, ({ stored, differentSelection }) => {
    setDrift(sameConfig(stored, session.original) ? null : stored);
    setChecked(differentSelection ? 'different' : mode === 'primary' ? 'primary' : 'current');
  }, () => setChecked('failed'));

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
      <Diff session={session} before={session.original} after={target}/>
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
          (p, r) => applyToStick(session, target, p, r, { mask: masked ? mask : DEVICE_SECTIONS }),
          block => actions.replace(block, partial ? 'Selected settings verified. Other edits remain in your draft.' :
            'Written and verified after restart.', partial))}><CheckCheck/>{device ? 'Write to controller' : 'Write to demo'}</button>}
      </div>
    </>}
    {!file && session.calibrationPending && !count && <Notice kind="warn">{pendingOperation(session)}</Notice>}
    {!file && !session.calibrationPending && <>
      <h3>Check stored settings</h3>
      <p className="dim">Compare what’s on the device now with the last read. Edits stay in the workspace.</p>
      {primary && !disconnected && !pendingOperation(session) && <p className="dim"><b>Check now</b> reads the current selection, which may be a spare. <b>Check primary slot</b> selects slot 0 for transfer and reads it. The running profile and stored settings stay unchanged.</p>}
      {checked === 'different' && <Notice kind="warn">The previous selection returned different settings from slot 0. Review the primary before continuing.</Notice>}
      {checked === 'failed' && !disconnected && <Notice kind="warn">The check did not finish. Check the device again before writing.</Notice>}
      {disconnected ? <Notice kind="warn">The USB session ended. Reconnect the same controller to check its stored settings. Your edits are still here.</Notice> : drift ? <>
        <Notice kind="warn">{checked === 'current' ? 'Settings have changed outside this workspace.' :
          'Slot 0 differs from the last read.'} Loading the controller’s copy discards your edits.</Notice>
        <Diff session={session} before={session.original} after={drift}/>
        <button className="btn" onClick={() => actions.replace(drift, 'Loaded the current controller settings.')}>Load controller settings</button>
      </> : checked && checked !== 'failed' && <Notice kind="ok">{checked === 'current' ?
        'The controller matches the last read.' + (primary ? ' This comparison covers the selected slot.' : '') : 'The primary profile matches the last read.'}</Notice>}
      <div className="row">
        <button className="btn" disabled={disconnected} onClick={() => check('current')}>Check now</button>
        {primary && !pendingOperation(session) && <button className="btn" disabled={disconnected}
          onClick={() => check('primary')}>Check primary slot</button>}
        {device && <button className="btn" onClick={() => check('reconnect')}><Usb/>Reconnect</button>}
      </div>
    </>}
  </Modal>;
}
