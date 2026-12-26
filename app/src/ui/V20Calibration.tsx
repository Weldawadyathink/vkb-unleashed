import { useEffect, useMemo, useRef, useState } from 'react';
import { formatFirmware } from '../core/block';
import { ngCalibrationSteps } from '../core/calibration';
import { reportFormats, Tester } from '../core/tester';
import { backupNg, type NgEntry } from '../core/v20Library';
import type { CalibrationChoice } from '../core/v20Usb';
import type { WebHidTransport } from '../core/webhid';
import { withGeneration } from '../usbMetadata';
import { AxisMeters } from './AxisMeters';
import { messageOf, Modal, Notice, Toggle } from './shared';
import type { V20Connection } from './V20Write';

function Travel({ hid }: { hid: WebHidTransport }) {
  const [reader] = useState(() => {
    try {
      const t = new Tester('USB', reportFormats(hid.device.collections));
      t.measure(false);
      return t;
    } catch { return undefined; }
  });
  const [, render] = useState(0);
  useEffect(() => {
    if (!reader?.axes.length) return;
    let dirty = false;
    const off = hid.onInput((id, bytes) => { reader.usb(id, bytes, performance.now()); dirty = true; });
    const timer = window.setInterval(() => {
      if (!dirty) return;
      dirty = false;
      render(n => n + 1);
    }, 50);
    return () => { off(); window.clearInterval(timer); };
  }, [hid, reader]);
  if (!reader?.axes.some(a => a.count)) return <Notice>Waiting for joystick input. Some controllers suspend output during calibration.</Notice>;
  return <>
    <AxisMeters t={reader}/>
    <small>Bars show joystick outputs and observed travel. The controller measures its sensors separately.</small>
  </>;
}

export function V20Calibration({ source, hid, close, done }: {
  source: V20Connection; hid: WebHidTransport; close: () => void;
  done: (copies: NgEntry[], message: string, cancelled: boolean) => void;
}) {
  const { read, version } = source;
  const [lost, disconnected] = useState(!hid.connected);
  const [text, type] = useState('');
  const [risk, accept] = useState(false);
  const [progress, status] = useState('');
  const [active, motion] = useState(false);
  const [complete, check] = useState(false);
  const [cancel, ask] = useState(false);
  const [step, go] = useState(0);
  const steps = useMemo(() => ngCalibrationSteps(read.original), [read]);
  const current = steps[step];
  const decision = useRef<(action: CalibrationChoice) => void>();
  const busy = useRef(false);
  const mounted = useRef(true);
  const ready = risk && text === 'CALIBRATE' && !lost && hid.connected;

  useEffect(() => {
    mounted.current = true;
    const unplug = (e: HIDConnectionEvent) => {
      if (e.device === hid.device) { disconnected(true); decision.current?.('interrupted'); }
    };
    const guard = (e: BeforeUnloadEvent) => {
      if (busy.current) { e.preventDefault(); e.returnValue = true; }
    };
    navigator.hid.addEventListener('disconnect', unplug);
    window.addEventListener('beforeunload', guard);
    return () => {
      mounted.current = false;
      decision.current?.('interrupted');
      navigator.hid.removeEventListener('disconnect', unplug);
      window.removeEventListener('beforeunload', guard);
    };
  }, [hid]);

  async function start() {
    if (busy.current || !ready) return;
    busy.current = true;
    status('Checking USB details…');
    let copies: NgEntry[] = [], problem = '', cancelled = false;
    try {
      const result = await withGeneration(hid, info => read.calibrate(hid, info, async originals => {
        copies = await backupNg(hid.name, version, originals, read);
        if (!mounted.current || !hid.connected) throw new Error('USB disconnected after the backup.');
      }, () => new Promise(resolve => {
        if (!mounted.current || !hid.connected) return resolve('interrupted');
        decision.current = action => {
          decision.current = undefined;
          motion(false);
          resolve(action);
        };
        motion(true);
      }), status));
      cancelled = result === 'cancel';
    } catch (e) {
      problem = read.attempted ? 'Calibration is unconfirmed. Keep the backup. Power cycle the controller before continuing. ' + messageOf(e) :
        'No calibration command was sent. ' + messageOf(e);
    } finally {
      busy.current = false;
      if (mounted.current) done(copies, problem, cancelled);
    }
  }

  return <Modal title="Full V20 calibration" locked={!!progress} onClose={close}>
    <h3>{hid.name} · {formatFirmware(version)}</h3>
    {active ? <>
      <section className="calibration-guide">
        <strong>{current.name}</strong>
        <p>{current.during}</p>
        {steps.length > 1 && <div className="spread">
          <button className="btn compact" disabled={!step} onClick={() => go(step - 1)}>Previous</button>
          <small>Guide {step + 1} of {steps.length}</small>
          <button className="btn compact" disabled={step === steps.length - 1} onClick={() => go(step + 1)}>Next group</button>
        </div>}
      </section>
      <Travel hid={hid}/>
      {cancel ? <Notice kind="warn">Ask the controller to discard this calibration and check the original settings?</Notice> : <>
        <p>Return spring-loaded controls to centre. Finishing can restart the controller.</p>
        <Toggle label="I moved every fitted axis through its full travel." checked={complete} set={check}/>
      </>}
      <div className="actions">
        {cancel ? <>
          <button className="btn" onClick={() => ask(false)}>Keep calibrating</button>
          <button className="btn risky" onClick={() => decision.current?.('cancel')}>Cancel and check</button>
        </> : <>
          <button className="btn" onClick={() => ask(true)}>Cancel calibration</button>
          <button className="btn primary" disabled={!complete} onClick={() => decision.current?.('finish')}>Finish calibration</button>
        </>}
      </div>
    </> : progress ? <p role="status">{progress}</p> : <>
      <Notice kind="warn">Experimental. No physical V20 calibration has been verified. This covers every axis. Finishing replaces the firmware’s calibration. A settings backup may omit sensor data.</Notice>
      <p>Close games and other controller software. Follow your model’s instructions, especially for levers and folding triggers. Keep USB connected.</p>
      {steps.map(s => <div key={s.name}><b>{s.name}</b><p className="dim">{s.before}</p></div>)}
      <p>The app will check this controller, save a local backup and read the original records again before starting.</p>
      <Toggle label="I have a separate backup and am ready to move all axes." checked={risk} set={accept}/>
      <label className="stack">Type CALIBRATE to confirm<input autoComplete="off" spellCheck={false} value={text}
        onChange={e => type(e.target.value)}/></label>
      {lost && <Notice kind="warn">Controller disconnected. Read it again.</Notice>}
      <div className="actions">
        <button className="btn" onClick={close}>Cancel</button>
        <button className="btn risky" disabled={!ready} onClick={start}>Start full calibration</button>
      </div>
    </>}
  </Modal>;
}
