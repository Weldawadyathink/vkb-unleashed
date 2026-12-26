import { useEffect, useMemo, useState } from 'react';
import { Crosshair, RotateCcw, Search, Settings2, Unplug } from 'lucide-react';
import { calibrate, maintenance, type CalibrationAction, type Maintenance } from '../maintenance';
import { pendingOperation, type Session } from '../session';
import { WebHidTransport } from '../core/webhid';
import { allSensors } from '../core/commands';
import { nxtModuleScan, storedMatches, type FoundModule } from '../core/moduleScan';
import { calibrationGuide, calibrationPlan } from '../core/calibration';
import { inputType, physicalAxisBase } from '../core/schema';
import { DemoPad } from './DemoPad';
import { ExtraBars } from './ExtraBars';
import { AxisBars } from './Live';
import { useLive } from './useLive';
import { Modal, Notice, NumberField, range, Toggle } from './shared';
import type { DeviceActions } from './operations';
import { Diff } from './Diff';
import { knownSlots } from '../recovery';
import { Inventory, slotNumbers } from './Recovery';

const titles = { calibrate: 'Start calibration', restart: 'Restart controller', scan: 'Find and show modules', discover: 'Find and auto-configure', defaults: 'Restore factory settings' };
const descriptions = {
  calibrate: 'Rest the stick at its centre. Release spring-loaded controls. Move every selected axis through its full travel after starting.',
  restart: 'Disconnect and restart the controller, then read and compare its stored settings. This interrupts input in running games.',
  scan: 'List attached NXT modules, restart the controller and verify stored settings. Input will stop briefly. This does not apply the detected configuration.',
  discover: 'Ask the firmware to detect connected grips and modules. This can replace mappings and change which inputs appear in games. Recalibrate after hardware changes.',
  defaults: 'Erase the current configuration and ask the controller to restore its factory defaults. You may need to rediscover modules and calibrate again.',
};

function ScanResult({ found, stored }: { found: FoundModule[]; stored: Uint8Array }) {
  if (!found.length) return <Notice>The controller returned no active NXT modules.</Notice>;
  return <>
    <div className="table-scroll"><table className="lines module-scan">
      <thead><tr><th>Detected slot</th><th>Module</th><th>Address</th><th><abbr title="Subaddress">Sub</abbr></th><th>Stored slot</th></tr></thead>
      <tbody>{found.map(m => <tr key={m.slot}>
        <td>{m.slot}</td><td>{m.name}</td><td>{m.address}</td><td>{m.sub ?? '—'}</td>
        <td>{storedMatches(stored, m).join(', ') || 'No match'}</td>
      </tr>)}</tbody>
    </table></div>
    <p className="dim">Stored slots match by device type and address. If you changed modules, check the wiring and addresses before using Detect modules to rebuild the configuration.</p>
  </>;
}

function ThrottleMark({ target }: { target: 0 | 50 | 100 }) {
  return <div className="throttle-mark" role="img" aria-label={'Throttle target ' + target + ' percent'}>
    <div className="throttle-track">
      {([0, 50, 100] as const).map(n => <span key={n} style={{ left: n + '%' }} className={n === target ? 'on' : ''}>{n}</span>)}
    </div>
  </div>;
}

const sensorList = (mask: number) => range(16).filter(i => mask & 1 << i).map(i => i + 1).join(', ');
type Job = Maintenance | 'calibrate';
export function Calibration({ session, actions, changed, stopWatching, saveMacros }: {
  session: Session; actions: DeviceActions; changed: boolean; stopWatching?: () => void; saveMacros?: () => void;
}) {
  const [job, ask] = useState<Job>();
  const [mask, setMask] = useState(() => allSensors(session.original));
  const [device, setDevice] = useState(1);
  const [typed, setTyped] = useState('');
  const [checked, check] = useState(false);
  const [reset, target] = useState<number>();
  const [result, setResult] = useState<{ before: Uint8Array; stored: Uint8Array; message: string; found?: FoundModule[] }>();
  const block = session.original;
  const parts = session.layout?.gladiator;
  const plan = useMemo(() => calibrationPlan(block, session.productId, parts), [block, session.productId, parts]);
  const stick = plan.gladiator;
  const guide = useMemo(() => calibrationGuide(plan, mask), [plan, mask]);
  const occupied = knownSlots(session);
  const chooseReset = (bits?: number) => { setTyped(''); check(false); target(bits); };
  const open = (task: Job) => { chooseReset(); ask(task); };
  const real = session.source === 'device';
  const disabled = (task: Job) => changed || !session.transport || !!pendingOperation(session) || !!stopWatching ||
    (task === 'defaults' && !!saveMacros);
  const submit = () => {
    if (!job || disabled(job)) return;
    ask(undefined); setResult(undefined);
    const complete = (stored: Uint8Array, message: string, found?: FoundModule[]) => {
      setResult({ before: block, stored, message, found });
      actions.replace(stored, message);
    };
    if (job === 'calibrate') {
      actions.run((progress, repick, interact) => calibrate(session, { mask, device },
        () => interact<CalibrationAction>('Calibration in progress', answer =>
          <Calibrating session={session} mask={mask} guide={guide} stick={stick?.title} answer={answer}/>), progress, repick),
      ({ stored, changed, action }) => complete(stored,
        action === 'cancel' ? 'Cancelled. Stored settings match the original.' :
        changed ? 'Calibration ended. Check the new measurements below.' : 'Calibration ended. No change detected in stored values.'));
    } else {
      const selection = job === 'defaults' && reset !== undefined ? { slots: reset } : undefined;
      actions.run((progress, repick) => maintenance(session, job, progress, repick, selection),
        ({ stored, changed, found }) => {
          if (found) return complete(stored, 'NXT scan complete. Stored settings match after restart.', found);
          if (job === 'defaults') actions.clearMacroBaseline();
          complete(stored, job === 'restart' ? 'Reconnected. Stored settings match.' : selection ?
            'Reset requested for slots ' + slotNumbers(selection.slots).join(', ') + '. Primary profile reloaded. Check the other slots in Diagnostics.' :
            changed ? 'Settings reloaded. Review what changed below.' : 'Command sent. No change detected in stored settings.');
        });
    }
  };
  return <>
    {session.source === 'file' ? <Notice>Connect a controller to calibrate, restart or restore factory settings.</Notice> :
      pendingOperation(session) ? <Notice kind="warn">{pendingOperation(session)}</Notice> :
      stopWatching ? <Notice kind="warn">Stop game detection before maintenance. A game rule could replace a new calibration.
        {' '}<button className="link" onClick={stopWatching}>Stop watching</button></Notice> :
      changed ? <Notice kind="warn">Write or discard current edits before changing settings on the device.</Notice> :
      !real && <Notice>Simulated calibration changes example gains. No USB device is affected.</Notice>}
    {result && <section className="panel"><h2>Last operation</h2><p>{result.message}</p>
      {result.found ? <ScanResult found={result.found} stored={result.stored}/> : <Diff session={session} before={result.before} after={result.stored}/>}</section>}
    <section className="panel">
      <div className="spread"><h2>Axis calibration <span className="pill unsure">Experimental</span></h2>
        <button className="btn primary" disabled={disabled('calibrate') || !mask} onClick={() => open('calibrate')}><Crosshair/>Start calibration</button></div>
      <p className="dim">The firmware measures sensor travel and writes the results. Leave all axes selected for a full calibration, or select the physical axes to recalibrate.</p>
      {stick && <div className="calibration-guide">
        <strong>{stick.title}</strong>
        <p>Match these sensor names to the controls on this stick before starting. Custom wiring can differ.</p>
        {!stick.mini && !!(stick.miniX | stick.miniY) &&
          <Notice kind="warn">The diagram shows a hat at A1, but this profile has A1 axis bindings. Check Grip &amp; base and the module settings before continuing.</Notice>}
      </div>}
      <div className="row">
        <button className="link" onClick={() => setMask(allSensors(block))}>Select all</button>
        <button className="link" onClick={() => setMask(0)}>Clear selection</button>
        {plan.groups.map(g => <button key={g.name} className="btn compact" onClick={() => setMask(g.mask)}
          title={'Select only sensors ' + sensorList(g.mask)} aria-pressed={mask === g.mask}>{g.name}</button>)}
      </div>
      <div className="table-scroll"><table className="lines"><thead><tr><th>Sensor</th><th>Output</th><th>Source</th><th>Gain high</th><th>Gain low</th><th>Bias</th></tr></thead>
        <tbody>{plan.rows.map(({ i, empty, sources, outputs }) => {
          const at = physicalAxisBase(i);
          const bias = (block[at + 6] | block[at + 7] << 8) << 19 >> 19;
          return <tr key={i}>
            <td><Toggle label={'Axis ' + (i + 1)} checked={!!(mask & 1 << i)} set={on => setMask(on ? mask | 1 << i : mask & ~(1 << i))}/></td>
            <td>{outputs.map(a => a.name).join(', ') || '—'}</td>
            <td>{stick?.names.has(i) && <><b>{stick.names.get(i)}</b><br/></>}
              {empty && !sources.length && !outputs.length ? 'Unused' : inputType(block, i)}
              {sources.length > 0 && <small> · {sources.join(', ')}</small>}</td>
            <td>{empty ? '—' : block[at + 4]}</td>
            <td>{empty ? '—' : block[at + 5]}</td><td>{empty ? '—' : bias}</td></tr>;
        })}</tbody></table></div>
      <details><summary>Multi-device configuration</summary>
        <p className="dim">For a device exposing multiple controllers, enter the controller number used for cancellation. Leave at 1 for a normal controller.</p>
        <NumberField label="Controller number" value={device} set={setDevice} min={1} max={8}/>
      </details>
    </section>
    <section className="panel"><h2>Device maintenance</h2>
      {(['restart', 'scan', 'discover', 'defaults'] as const).map(id => {
        if (id === 'scan' && !nxtModuleScan(session.name, session.capability?.platform)) return null;
        const Icon = { restart: Unplug, scan: Search, discover: Settings2, defaults: RotateCcw }[id];
        return <div key={id} className="maintenance-row">
          <div><b>{titles[id]}</b><p className="dim">{descriptions[id]}</p>
            {id === 'defaults' && saveMacros && session.transport && <Notice kind="warn">
              Save or undo unsaved macro edits before a reset. <button className="link" onClick={saveMacros}>Save macro bank</button>
            </Notice>}
          </div>
          <button className={'btn ' + (id === 'defaults' ? 'risky' : '')} disabled={disabled(id)} onClick={() => open(id)}><Icon/>{{ restart: 'Restart', scan: 'Scan modules', discover: 'Detect modules', defaults: 'Restore defaults' }[id]}</button>
        </div>;
      })}
    </section>
    {job && <Modal title={titles[job]} onClose={() => ask(undefined)}>
      {job === 'calibrate' && stick ? <p><strong>{stick.title}</strong> · Only this controller will be calibrated.</p> :
      job === 'calibrate' && guide.stecs ? <section className="calibration-guide">
        <strong>STECS · Starting position</strong>
        <ThrottleMark target={50}/>
        <p>Line up each throttle lever with the 50 mark on the base. Centre the STEM up/down lever if fitted. Release spring-loaded controls.</p>
        <small>Follow the marks on your hardware even if the joystick output is reversed.</small>
      </section> : <p>{descriptions[job]}</p>}
      {job === 'defaults' && <>
        <Inventory session={session} actions={actions} onChange={() => chooseReset()}/>
        {occupied !== undefined && <div className="seg">
          <button className={reset === undefined ? 'on' : ''} onClick={() => chooseReset()}>Full factory reset</button>
          <button className={reset !== undefined ? 'on' : ''} onClick={() => chooseReset(0)}>Selected slots</button>
        </div>}
        {reset !== undefined && occupied !== undefined && <div className="part-list">
          {slotNumbers(occupied).map(slot =>
            <Toggle key={slot} label={'Slot ' + slot + (slot === 0 ? ' · primary' : '')} checked={!!(reset & (1 << slot))}
              set={() => chooseReset(reset ^ (1 << slot))}/>)}
        </div>}
        <Notice kind="warn">{reset === undefined ? 'Full reset can erase every slot and saved macros.' :
          reset === 0 ? 'Select one or more profiles to reset.' : reset === 255 ? 'Use Full factory reset to reset all eight slots.' :
            'Experimental reset for slots ' + slotNumbers(reset).join(', ') + '. Some firmware may reset all settings.'}</Notice>
      </>}
      {job === 'calibrate' && <>
        <p>Selected sensors <b>{sensorList(mask)}</b></p>
        {plan.stecs && !guide.stecs && <Notice>Follow the start marks for your STECS model. Centre the levers that have a centre marker before starting.</Notice>}
        {guide.prepare.map(step => <div className="stack" key={step.name}>
          <b>{step.name}</b><span>{step.before}</span>
        </div>)}
      </>}
      {real && <>
        <Notice kind="warn">This command is based on VKB’s software and has not been validated on your hardware. Keep the controller connected.
          {job !== 'restart' && ' The app will save a verified copy of your current settings first. It cannot back up the firmware.'}</Notice>
        <Toggle label="I understand the risks and have closed other configuration tools." checked={checked} set={check}/>
        {job === 'defaults' && <label className="stack">Type RESET to confirm<input autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)}/></label>}
      </>}
      <div className="actions"><button className="btn" onClick={() => ask(undefined)}>Cancel</button>
        <button className={'btn ' + (job === 'defaults' ? 'risky' : 'primary')} disabled={disabled(job) || reset === 0 || reset === 255 || real && (!checked || (job === 'defaults' && typed !== 'RESET'))}
          onClick={submit}>{titles[job]}</button></div>
    </Modal>}
  </>;
}

function Calibrating({ session, mask, guide, stick, answer }: {
  session: Session; mask: number; guide: ReturnType<typeof calibrationGuide>; stick?: string; answer: (action: CalibrationAction) => void;
}) {
  useEffect(() => {
    const t = session.transport;
    if (!(t instanceof WebHidTransport)) return;
    if (!t.connected) { answer('interrupted'); return; }
    const unplug = (e: HIDConnectionEvent) => { if (e.device === t.device) answer('interrupted'); };
    navigator.hid.addEventListener('disconnect', unplug);
    return () => navigator.hid.removeEventListener('disconnect', unplug);
  }, [session.transport, answer]);
  const live = useLive(session, 0, 'detailed');
  const { stecs, movements: steps } = guide;
  const [step, go] = useState(0);
  const current = steps[step];
  const [complete, setComplete] = useState(false);
  const [cancel, setCancel] = useState(false);
  return <>
    {stick ? <p><strong>{stick}</strong> · Work through the selected controls. The controller keeps measuring between steps.</p> :
      stecs ? <p>Follow the marks on the throttle base in order. The controller keeps measuring as you advance the guide.</p> :
      <p>Slowly move each selected control from one end to the other, including twist, levers and mini-sticks. Release spring-loaded controls to centre before finishing.</p>}
    <p>Selected sensors <b>{sensorList(mask)}</b></p>
    {current && <section className="calibration-guide" aria-live="polite">
      <div className="spread">
        <strong>{current.name}</strong>
        {current.mask ? <small>Sensors {sensorList(current.mask)}</small> : <small>STECS</small>}
      </div>
      {current.marker !== undefined && <ThrottleMark target={current.marker}/>}
      <p>{current.during}</p>
      {steps.length > 1 && <div className="spread">
        <button className="btn compact" disabled={!step} onClick={() => go(step - 1)}>Previous</button>
        <small>Guide {step + 1} of {steps.length}</small>
        <button className="btn compact" disabled={step === steps.length - 1} onClick={() => go(step + 1)}>{stecs || stick ? 'Next step' : 'Next group'}</button>
      </div>}
    </section>}
    <DemoPad session={session}/>
    {live?.monitor.joystickCount ? <AxisBars block={session.original} history={live.monitor.primary} all={false}/> :
      <Notice>No joystick report yet. Some controllers suspend normal output during calibration.</Notice>}
    <ExtraBars session={session}/>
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
