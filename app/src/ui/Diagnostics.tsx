import { useMemo, useState } from 'react';
import { Check, Download, Radio, Search } from 'lucide-react';
import { blockCrcOk, cfgEncrypt, firmwareText, firmwareWord, typeId } from '../core/block';
import { hex } from '../core/bytes';
import { reportSummary, type Unit } from '../core/commands';
import { extDevice } from '../core/schema';
import { WebHidTransport } from '../core/webhid';
import { compareRam, enableStatistics, getUnits, inspectModule, readSlot } from '../maintenance';
import { download, sameConfig, slug, type Session } from '../session';
import { Diff } from './Changes';
import { useLive } from './useLive';
import { hexId, Notice, NumberField, range } from './shared';
import type { DeviceActions } from './operations';

export function HidView({ device }: { device: HIDDevice }) {
  const reports = useMemo(() => reportSummary(device.collections), [device]);
  return <section className="panel">
    <div className="spread"><h2>HID descriptors</h2>
      <button className="btn" onClick={() => {
        const { vendorId, productId, productName, collections } = device;
        download('vkb-hid.json', new TextEncoder().encode(JSON.stringify({ vendorId, productId, productName, reports, collections }, null, 2)), 'application/json');
      }}><Download/>Export JSON</button></div>
    <p className="dim">{device.productName} · {hexId(device.vendorId)}:{hexId(device.productId)} · report sizes exclude the ID.</p>
    <div className="table-scroll"><table className="lines"><thead><tr>
      <th>Usage page</th><th>Usage</th><th>Report</th><th>ID</th><th>Bytes</th><th>Items</th>
    </tr></thead><tbody>{reports.map((r, i) => <tr key={i}>
      <td>0x{hexId(r.group)}</td><td>0x{hexId(r.usage)}</td><td>{r.kind}</td>
      <td>0x{hexId(r.id, 2)}</td><td>{r.bytes}</td><td>{r.items}</td>
    </tr>)}</tbody></table></div>
    {!reports.length && <p className="dim">No reports exposed for this interface.</p>}
  </section>;
}

function Bus({ session, actions }: { session: Session; actions: DeviceActions }) {
  const live = useLive(session, 0, true);
  const stats = live?.monitor.service.bus;
  const [requested, setRequested] = useState(false);
  const sensors = live?.monitor.service.sensors;
  const encoders = live?.monitor.service.encoders;
  return <section className="panel">
    <div className="spread"><h2>Sensor and bus errors</h2>
      <button className="btn" onClick={() => actions.run(() => enableStatistics(session), () => setRequested(true))}><Radio/>Request statistics</button>
    </div>
    <p className="dim">Requests the device’s error stream. Firmware may continue reporting until the next restart. An empty module reading means it wasn’t polled.</p>
    {stats ? <div className="table-scroll"><table className="lines"><thead><tr>
      <th>Channel</th><th>Sensor error level</th><th>Module</th><th>Bus errors</th>{sensors && <th>Raw position</th>}
    </tr></thead><tbody>{range(8).map(i => <tr key={i}>
      <td>{i + 1}</td><td><span className={'pill ' + (stats.sensors[i] ? 'warn' : 'ok')}>{stats.sensors[i]}</span></td>
      <td>{extDevice(session.original, i).name}</td>
      <td>{stats.modules[i] === null ? '—' : stats.modules[i] + '%'}</td>
      {sensors && <td className="mono">{sensors.values[i]}</td>}</tr>)}</tbody></table></div>
      : requested && <Notice>Request acknowledged. Waiting for service report 0x08, subtype 0x05.</Notice>}
    {encoders && <p>Encoder positions <code>{encoders.values.join(' · ')}</code></p>}
  </section>;
}

export function Diagnostics({ session, actions }: { session: Session; actions: DeviceActions }) {
  const [units, setUnits] = useState<Unit[]>();
  const [module, setModule] = useState<Awaited<ReturnType<typeof inspectModule>>>();
  const [index, select] = useState(1);
  const [compare, setCompare] = useState<{ name: string; data: Uint8Array }>();
  const [profile, setProfile] = useState(1);
  const b = session.original;
  const t = session.transport;
  return <>
    <div className="stats">{[
      ['Interface', session.source === 'device' ? 'WebHID' : session.source === 'demo' ? 'Simulated' : 'File'],
      ['Device ID', session.productId == null ? '—' : '231D:' + hexId(session.productId)],
      ['Hardware type', '0x' + hexId(typeId(b), 2)], ['Firmware', firmwareText(b)],
      ['Config size', b.length + ' B'], ['Checksum', blockCrcOk(b) ? 'Valid' : 'Invalid'],
    ].map(([label, value]) => <div className="stat" key={label}><div className="v">{value}</div><div className="k">{label}</div></div>)}</div>
    {!t ? <Notice>Open a USB controller to inspect reports and compare its active settings.</Notice> : <>
      <Bus session={session} actions={actions}/>
      <section className="panel">
        <div className="spread"><h2>Configuration checks</h2>
          <button className="btn" onClick={() => actions.run(() => compareRam(session), data => setCompare({ name: 'RAM', data }))}><Search/>Compare RAM</button>
        </div>
        <p className="dim">Compare live memory with the last stored settings, excluding unsaved edits.</p>
        {firmwareWord(b) > 0x219e && <>
          <h3>Onboard profile slots <span className="pill unsure">Experimental</span></h3>
          <p className="dim">For XT2 firmware with multiple profiles. Temporarily selects a slot to read it, then returns to slot 0 and verifies that settings match. Use only when slot 0 is active.</p>
          <div className="row">
            <NumberField label="Slot" value={profile} min={1} max={7} set={setProfile}/>
            <button className="btn" onClick={() => actions.run(() => readSlot(session, profile), data => setCompare({ name: 'Slot ' + profile, data }))}>Read slot</button>
          </div>
        </>}
        {compare && <>
          <div className="spread"><h3>{compare.name}</h3>
            <button className="btn" onClick={() => download(slug(session.name + '-' + compare.name) + '.cfg', cfgEncrypt(compare.data))}><Download/>Export .cfg</button></div>
          {sameConfig(b, compare.data) ? <p className="row"><Check size={16}/>Matches the stored configuration.</p> : <Diff before={b} after={compare.data}/>}
        </>}
      </section>
      <section className="panel">
        <div className="spread"><h2>Connected modules <span className="pill unsure">Experimental</span></h2>
          <button className="btn" onClick={() => actions.run(() => getUnits(session), setUnits)}>Read units</button>
        </div>
        <p className="dim">Read the connected units and inspect an individual external device slot. Firmware support varies.</p>
        {units && (units.length ? <div className="table-scroll"><table className="lines">
          <thead><tr><th>Unit</th><th>Type</th><th>Registers</th><th>LEDs</th><th>Axes</th><th>Raw bytes</th></tr></thead>
          <tbody>{units.map(r => <tr key={r.index}><td>{r.index + 1}</td><td>{r.type}</td><td>{r.registers}</td>
            <td>{r.leds}</td><td>{r.axes}</td><td><code>{hex(r.raw)}</code></td></tr>)}</tbody>
        </table></div> : <p>No populated units returned.</p>)}
        <div className="row">
          <NumberField label="Module slot" value={index} min={1} max={8} set={select}/>
          <button className="btn" onClick={() => actions.run(() => inspectModule(session, index - 1), setModule)}>Inspect module</button>
        </div>
        {module && <p>Slot {module.slot + 1} · version 0x{hexId(module.version)} · {module.buttons} buttons · <code>{hex(module.bytes)}</code></p>}
      </section>
      {t instanceof WebHidTransport && <HidView device={t.device}/>}
    </>}
  </>;
}
