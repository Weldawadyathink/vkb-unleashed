import { useState } from 'react';
import { Download, Stethoscope } from 'lucide-react';
import { checkAdvice, checkController, checkNames, checkV20, type ControllerReport } from '../controllerCheck';
import type { Capability } from '../core/metadata';
import type { WebHidTransport } from '../core/webhid';
import type { NgRead } from '../core/v20Usb';
import { macroSupport } from '../core/macros';
import { download, type Session } from '../session';
import { hexId, messageOf, Modal, Notice, Toggle } from './shared';
import type { DeviceActions } from './operations';

const status = { pass: 'Passed', different: 'Differs', failed: 'Failed', skipped: 'Skipped' };

function Result({ report }: { report: ControllerReport }) {
  const failed = report.results.find(row => row.status === 'failed');
  const received = report.inputs.reduce((n, entry) => n + entry.count, 0);
  const retries = report.results.reduce((n, entry) => n + (entry.retries ?? 0), 0);
  const json = JSON.stringify(report, null, 2);
  return <>
    <Notice kind={failed ? 'warn' : 'ok'}>
      {report.source === 'simulation' && 'Simulation · '}
      {failed?.fault ? checkAdvice[failed.fault] : 'Stored settings read back consistently. This checks reading only.'}
    </Notice>
    {'slotsRequested' in report && <p className="dim">Slot {report.slot} · {report.slotsRequested} {report.slotsRequested === 1 ? 'slot' : 'slots'} requested · {report.usbFirmware === report.firmware ? 'Firmware ' + report.firmware : 'USB firmware ' + report.usbFirmware + ' · Stored firmware ' + report.firmware}</p>}
    <div className="table-scroll"><table className="lines check-results">
      <thead><tr><th>Last check</th><th>Result</th><th>Time</th></tr></thead>
      <tbody>{report.results.map(row => <tr key={row.step}>
        <td>{checkNames[row.step]}</td>
        <td><span className={'pill ' + (row.status === 'pass' ? 'ok' : row.status === 'skipped' ? '' : 'warn')}>{status[row.status]}</span></td>
        <td>{row.status === 'skipped' ? '—' : row.ms + ' ms'}</td>
      </tr>)}</tbody>
    </table></div>
    {report.results.some(row => row.status === 'different') && <p>Live settings differ from storage. Use Compare RAM to review the differences.</p>}
    <p className="dim">{report.durationMs} ms total · {received} input reports · {retries} stale replies retried on completed reads.
      {retries > 0 && ' A stale reply after an identity request is common.'}
      {!received && ' Move a control while running the check to look for live input.'}</p>
    <details><summary>Preview check report</summary>
      <pre className="check-json">{json}</pre>
    </details>
    <div className="row">
      <button className="btn" onClick={() => download('vkb-check-' + report.format.toLowerCase() + '.json',
        new TextEncoder().encode(json), 'application/json')}><Download/>Save check report</button>
      {report.inputs.map(i => <span className="pill mono" key={i.id}>0x{hexId(i.id, 2)} × {i.count}</span>)}
    </div>
  </>;
}

export function ControllerCheck({ session, actions }: { session: Session; actions: DeviceActions }) {
  const [ram, setRam] = useState(false);
  const [macros, setMacros] = useState(false);
  const [result, setResult] = useState<{ report: ControllerReport; original: Uint8Array; transport: Session['transport'] }>();
  const supported = macroSupport(session.original);
  return <section className="panel controller-check">
    <div className="spread">
      <h2>Controller check</h2>
      <button className="btn" onClick={() => {
        const { original, transport } = session;
        setResult(undefined);
        actions.run(progress => checkController(session, { ram, macros: macros && supported }, progress),
          report => setResult({ report, original, transport }));
      }}><Stethoscope/>Run read-only checks</button>
    </div>
    <p className="dim">Read stored settings twice, verify checksums and test a profile export in memory. Move a control during the check to test input.</p>
    <div className="row">
      <Toggle label="Include RAM comparison" checked={ram} set={setRam}/>
      <Toggle label="Include macro bank" disabled={!supported} checked={macros && supported} set={setMacros}/>
    </div>
    <p className="dim">The local report includes model IDs, firmware, USB report sizes, counts and timings. It excludes names, serial numbers, profiles, macros and input values. Nothing is uploaded.</p>
    {result && result.original === session.original && result.transport === session.transport && <Result report={result.report}/>}
  </section>;
}

export type RunV20Check = (work: (t: WebHidTransport, info: Capability, progress: (text: string) => void) =>
  Promise<ControllerReport>) => Promise<ControllerReport>;

export function V20Check({ read, progress, lost, close, run }: {
  read: NgRead; progress: string; lost: boolean; close: () => void; run: RunV20Check;
}) {
  const [all, setAll] = useState(false);
  const [inventory, setInventory] = useState(false);
  const [macros, setMacros] = useState(false);
  const [result, show] = useState<ControllerReport>();
  const [error, warn] = useState('');
  async function start() {
    if (lost || progress) return;
    show(undefined); warn('');
    try {
      const options = { all, inventory, macros: macros && !read.macroRefusal };
      show(await run((t, info, status) => checkV20(read, t, info, options, status)));
    } catch (e) { warn(messageOf(e)); }
  }
  return <Modal title="V20 controller check" wide locked={!!progress} onClose={close}>
    {progress ? <p role="status">{progress}</p> : <>
      {!result && <>
        <p>Check identity, read the controller and slot {read.slot} twice and test a profile export in memory. Move a control during the check to test input.</p>
        <p>The app temporarily selects each requested slot for reading. It leaves your drafts and the running profile alone. Close other controller software first.</p>
      </>}
      <div className="row">
        {read.slots.length > 1 && <Toggle label="Check all occupied slots" checked={all} set={setAll}/>}
        <Toggle label="Include unit inventory" checked={inventory} set={setInventory}/>
        <Toggle label="Include macro bank" disabled={!!read.macroRefusal} checked={macros && !read.macroRefusal} set={setMacros}/>
      </div>
      {read.macroRefusal && <p className="dim">{read.macroRefusal}</p>}
      {!result && <p className="dim">The local report includes model numbers, firmware, slot number, report sizes, counts and timings. It excludes names, serial numbers, profiles, macros and input values. Nothing is uploaded.</p>}
      {lost && <Notice kind="warn">Controller disconnected. Reconnect and read it again before checking.</Notice>}
      {error && <Notice kind="warn">{error}</Notice>}
      <div className="row"><button className="btn primary" disabled={lost} onClick={start}><Stethoscope/>Run read-only checks</button></div>
      {result && <Result report={result}/>}
    </>}
  </Modal>;
}
