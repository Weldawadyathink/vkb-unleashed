import { useState } from 'react';
import { Crosshair, RotateCcw, Settings2, Unplug } from 'lucide-react';
import { calibrate, maintenance, type Maintenance } from '../maintenance';
import type { Session } from '../session';
import { axisInfo } from '../core/input';
import { inputType, physicalAxisBase, physicalAxisUnused } from '../core/schema';
import { DemoPad } from './DemoPad';
import { AxisBars } from './Live';
import { useLive } from './useLive';
import { Modal, Notice, NumberField, range, Toggle } from './shared';
import type { DeviceActions } from './operations';
import { Diff } from './Changes';

const titles = { calibrate: 'Start calibration', restart: 'Restart controller', discover: 'Find and auto-configure', defaults: 'Restore factory settings' };
const descriptions = {
  calibrate: 'Rest the stick at its centre. Release spring-loaded controls. Move every selected axis through its full travel after starting.',
  restart: 'Disconnect and restart the controller, then read and compare its stored settings. This interrupts input in running games.',
  discover: 'Ask the firmware to detect connected grips and modules. This can replace mappings and change which inputs appear in games. Recalibrate after hardware changes.',
  defaults: 'Erase the current configuration and ask the controller to restore its factory defaults. You may need to rediscover modules and calibrate again.',
};

type Job = Maintenance | 'calibrate';
export function Calibration({ session, actions, changed }: { session: Session; actions: DeviceActions; changed: boolean }) {
  const [job, ask] = useState<Job>();
  const [mask, setMask] = useState(255);
  const [device, setDevice] = useState(1);
  const [typed, setTyped] = useState('');
  const [checked, check] = useState(false);
  const [result, setResult] = useState<{ before: Uint8Array; stored: Uint8Array; message: string }>();
  const block = session.original;
  const open = (task: Job) => { setTyped(''); check(false); ask(task); };
  const real = session.source === 'device';
  const disabled = changed || !session.transport;
  const submit = () => {
    if (!job || disabled) return;
    ask(undefined); setResult(undefined);
    const complete = (stored: Uint8Array, message: string) => {
      setResult({ before: block, stored, message });
      actions.replace(stored, message);
    };
    if (job === 'calibrate') {
      actions.run((progress, repick, interact) => calibrate(session, { mask, device },
        () => interact<'finish' | 'cancel'>('Calibration in progress', answer =>
          <Calibrating session={session} mask={mask} answer={answer}/>), progress, repick),
      ({ stored, changed, action }) => complete(stored,
        action === 'cancel' ? 'Cancelled. Stored settings match the original.' :
        changed ? 'Calibration ended. Check the new measurements below.' : 'Calibration ended. No change detected in stored values.'));
    } else {
      actions.run((progress, repick) => maintenance(session, job, progress, repick),
        ({ stored, changed }) => complete(stored, job === 'restart' ? 'Reconnected. Stored settings match.' :
          changed ? 'Settings reloaded. Review what changed below.' : 'Command sent. No change detected in stored settings.'));
    }
  };
  return <>
    {session.source === 'file' ? <Notice>Connect a controller to calibrate, restart or restore factory settings.</Notice> :
      changed ? <Notice kind="warn">Write or discard current edits before changing settings on the device.</Notice> :
      !real && <Notice>Simulated calibration changes example gains. No USB device is affected.</Notice>}
    {result && <section className="panel"><h2>Last operation</h2><p>{result.message}</p>
      <Diff before={result.before} after={result.stored}/></section>}
    <section className="panel">
      <div className="spread"><h2>Axis calibration <span className="pill unsure">Experimental</span></h2>
        <button className="btn primary" disabled={disabled || !mask} onClick={() => open('calibrate')}><Crosshair/>Start calibration</button></div>
      <p className="dim">The firmware measures sensor travel and writes the results. Leave all axes selected for a full calibration, or select the physical axes to recalibrate.</p>
      <div className="row">
        <button className="link" onClick={() => setMask(255)}>Select all</button>
        <button className="link" onClick={() => setMask(0)}>Clear selection</button>
      </div>
      <div className="table-scroll"><table className="lines"><thead><tr><th>Sensor</th><th>Output</th><th>Source</th><th>Gain high</th><th>Gain low</th><th>Bias</th></tr></thead>
        <tbody>{range(8).map(i => {
          const at = physicalAxisBase(i), empty = physicalAxisUnused(block, i);
          const bias = (block[at + 6] | block[at + 7] << 8) << 19 >> 19;
          return <tr key={i}>
            <td><Toggle label={'Axis ' + (i + 1)} checked={!!(mask & 1 << i)} set={on => setMask(on ? mask | 1 << i : mask & ~(1 << i))}/></td>
            <td>{range(8).map(n => axisInfo(block, n)).filter(a => a.enabled && a.sensor === i).map(a => a.name).join(', ') || '—'}</td>
            <td>{empty ? 'Unused' : inputType(block, i)}</td><td>{empty ? '—' : block[at + 4]}</td>
            <td>{empty ? '—' : block[at + 5]}</td><td>{empty ? '—' : bias}</td></tr>;
        })}</tbody></table></div>
      <details><summary>Multi-device configuration</summary>
        <p className="dim">For a device exposing multiple controllers, enter the controller number used for cancellation. Leave at 1 for a normal controller.</p>
        <NumberField label="Controller number" value={device} set={setDevice} min={1} max={8}/>
      </details>
    </section>
    <section className="panel"><h2>Device maintenance</h2>
      {(['restart', 'discover', 'defaults'] as const).map((id, i) => {
        const Icon = [Unplug, Settings2, RotateCcw][i];
        return <div key={id} className="maintenance-row">
          <div><b>{titles[id]}</b><p className="dim">{descriptions[id]}</p></div>
          <button className={'btn ' + (id === 'defaults' ? 'risky' : '')} disabled={disabled} onClick={() => open(id)}><Icon/>{['Restart', 'Detect modules', 'Restore defaults'][i]}</button>
        </div>;
      })}
    </section>
    {job && <Modal title={titles[job]} onClose={() => ask(undefined)}>
      <p>{descriptions[job]}</p>
      {job === 'calibrate' && <p>Selected sensors <b>{range(8).filter(n => mask & 1 << n).map(n => n + 1).join(', ')}</b></p>}
      {real && <>
        <Notice kind="warn">This command is based on VKB’s software and has not been validated on your hardware. Keep the controller connected.
          {job !== 'restart' && ' The app will save a verified copy of your current settings first. It cannot back up the firmware.'}</Notice>
        <Toggle label="I understand the risks and have closed other configuration tools." checked={checked} set={check}/>
        {job === 'defaults' && <label className="stack">Type RESET to confirm<input autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)}/></label>}
      </>}
      <div className="actions"><button className="btn" onClick={() => ask(undefined)}>Cancel</button>
        <button className={'btn ' + (job === 'defaults' ? 'risky' : 'primary')} disabled={real && (!checked || (job === 'defaults' && typed !== 'RESET'))}
          onClick={submit}>{titles[job]}</button></div>
    </Modal>}
  </>;
}

function Calibrating({ session, mask, answer }: { session: Session; mask: number; answer: (action: 'finish' | 'cancel') => void }) {
  const live = useLive(session, 0, true);
  const [complete, setComplete] = useState(false);
  const [cancel, setCancel] = useState(false);
  return <>
    <p>Slowly move each selected control from one end to the other, including twist, levers and mini-sticks. Release spring-loaded controls to centre before finishing.</p>
    <p>Selected sensors <b>{range(8).filter(n => mask & 1 << n).map(n => n + 1).join(', ')}</b></p>
    <DemoPad session={session}/>
    {live?.monitor.joystickCount ? <AxisBars block={session.original} live={live} all={false}/> :
      <Notice>No joystick report yet. Some controllers suspend normal output during calibration.</Notice>}
    <small>Bars show joystick outputs and their observed ranges. The firmware measures physical sensors separately.</small>
    {cancel ? <Notice kind="warn">Discard this calibration and check that the original settings are intact?</Notice> :
      <Toggle label="I moved all selected controls through their full range." checked={complete} set={setComplete}/>}
    <div className="actions">
      {cancel ? <>
        <button className="btn" onClick={() => setCancel(false)}>Keep calibrating</button>
        <button className="btn risky" onClick={() => answer('cancel')}>Cancel and check</button>
      </> : <>
        <button className="btn" onClick={() => setCancel(true)}>Cancel calibration</button>
        <button className="btn primary" disabled={!complete} onClick={() => answer('finish')}>Finish and read back</button>
      </>}
    </div>
  </>;
}
