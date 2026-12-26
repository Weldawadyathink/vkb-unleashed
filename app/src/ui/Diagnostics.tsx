import { useMemo, useState } from 'react';
import { Check, Download, Radio, Search } from 'lucide-react';
import type { Editor } from '../App';
import { BLOCK_SIZE, blockCrcOk, cfgEncrypt, firmwareText, firmwareWord, typeId } from '../core/block';
import { hex } from '../core/bytes';
import { reportSummary, unitTypes, type Unit } from '../core/commands';
import { throttleFamily } from '../core/detents';
import { foreignSigns } from '../core/identity';
import { reviewIssues } from '../core/review';
import { extDevice } from '../core/schema';
import { WebHidTransport } from '../core/webhid';
import { compareRam, enableStatistics, getUnits, inspectModule, readSlot } from '../maintenance';
import { download, sameConfig, slug, type Session } from '../session';
import { slotWriteRefusal, writeSlot, type SlotSnapshot } from '../slots';
import { canReadStrings, readMetadata } from '../usbMetadata';
import { Diff } from './Diff';
import { Compare } from './Profiles';
import { activeRestriction } from '../core/activeSlot';
import { ActiveProfile } from './ActiveProfile';
import { ControllerCheck } from './ControllerCheck';
import { Recovery } from './Recovery';
import { useLive } from './useLive';
import { hexId, Issues, Modal, Notice, NumberField, range, Toggle } from './shared';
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
  const live = useLive(session, 0, 'detailed');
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

type Props = { session: Session; actions: DeviceActions; ed: Editor };

function SlotReview({ session, target, wanted, done }: {
  session: Session; target: SlotSnapshot; wanted: Uint8Array; done: (result: boolean) => void;
}) {
  const [confirmed, confirm] = useState(false);
  const before = target.blank ? session.original : target.data;
  const issues = reviewIssues(session.original, wanted, throttleFamily(session.productId, session.name));
  const duplicate = sameConfig(session.original, wanted);
  return <>
    <p>{session.name} · Slot {target.slot} {target.blank ? 'appears empty. Comparing the draft with slot 0.' :
      'will be replaced. Comparing the draft with this slot’s current settings.'}</p>
    <Diff session={session} before={before} after={wanted}/>
    <Issues list={issues}/>
    {!target.blank && <button className="btn" onClick={() =>
      download(slug(session.name + '-slot-' + target.slot) + '.cfg', cfgEncrypt(target.data))}><Download/>Export existing slot</button>}
    {session.source === 'demo' ? <Notice>Only the simulated controller will change.</Notice> :
      <Notice kind="warn">
        <p>Experimental hardware command. Check the mappings, USB interfaces and calibration. Firmware may ignore the chosen slot or overwrite primary settings. The app saves local recovery copies before writing and checks both profiles after restart.</p>
        {foreignSigns(session.original, wanted).map(sign => <p key={sign}>{sign}</p>)}
      </Notice>}
    {duplicate && <Notice kind="warn">This would duplicate slot 0. Identical contents prevent independent verification of slot selection and block future writes to this slot here.</Notice>}
    <Toggle checked={confirmed} set={confirm} label={'I reviewed the settings and want to write slot ' + target.slot + '.'}/>
    <div className="actions"><button className="btn" onClick={() => done(false)}>Cancel</button>
      <button className="btn risky" disabled={!confirmed} onClick={() => done(true)}>Write slot {target.slot}</button></div>
  </>;
}

function Metadata({ session, actions, ed, select }: Props & { select: (n: number) => void }) {
  const info = session.capability;
  const labels = session.labels;
  const read = (group: 'labels' | 'info') => actions.run(async progress => {
    progress(group === 'labels' ? 'Reading button labels…' : 'Reading device information…');
    await readMetadata(session, group);
  }, () => {
    const slots = session.capability?.slots;
    if (group === 'info' && slots !== undefined)
      select(range(8).find(n => n > 0 && (slots & (1 << n))) ?? 1);
  });
  return <section className="panel usb-strings">
    <div className="spread"><h2>USB information</h2>
      {canReadStrings(session) && <div className="row">
        <button className="btn" onClick={() => read('info')}>Read device info</button>
        <button className="btn" onClick={() => read('labels')}>Read button labels</button>
      </div>}
    </div>
    <p className="dim">{!canReadStrings(session) ? 'Use the desktop app to read USB strings.' :
      session.source === 'device' && !window.unleashed ? 'Choose the same controller in the USB picker. Some drivers restrict access. If this fails, try the desktop app.' :
      'Read optional controller details and physical control names. Labels apply until you disconnect or restart.'}</p>
    {info && <>
      {Object.entries({ Platform: info.platform, Generation: info.generation, 'Configuration status': info.status, 'Multi-device': info.multi,
        'T-Link support': info.tLink === undefined ? 'Unknown' : info.tLink ? 'Advertised' : 'Not advertised' })
        .map(([key, value]) => value && <div className="summary-row" key={key}><span>{key}</span><b>{value}</b></div>)}
      {info.slots !== undefined ? <div className="summary-row"><span>Stored slots</span>
        <b>{range(8).filter(n => info.slots! & (1 << n)).join(', ') || 'None reported'}</b></div> :
        <p className="dim">No onboard slot inventory reported.</p>}
      {info.profiles[0] && <div className="summary-row"><span>Slot 0 · primary</span><b>{info.profiles[0]}</b></div>}
    </>}
    {labels && (labels.size ? <details><summary>{labels.size} button labels · open a line in Buttons</summary>
      <div className="row">{[...labels].sort(([a], [b]) => a - b).map(([n, name]) =>
        <button className="btn" key={n} onClick={() => ed.go('buttons', n - 1)}>{n} · {name}</button>)}</div>
    </details> : <p>No numbered button labels found.</p>)}
  </section>;
}

export function Diagnostics({ session, actions, ed }: Props) {
  const [units, setUnits] = useState<Unit[]>();
  const [module, setModule] = useState<Awaited<ReturnType<typeof inspectModule>>>();
  const [index, select] = useState(1);
  const [compare, setCompare] = useState<{ name: string; data: Uint8Array }>();
  const [profile, setProfile] = useState(1);
  const [loading, showLoad] = useState(false);
  const info = session.capability;
  const occupied = (n: number) => info?.slots === undefined || !!(info.slots & (1 << n));
  const b = session.original;
  const t = session.transport;
  const slotsSupported = b.length === BLOCK_SIZE && firmwareWord(b) > 0x219e && (!info?.generation || info.generation.startsWith('XT2'));
  const refusal = slotsSupported && slotWriteRefusal(session, profile, ed.block);
  const write = () => actions.run((progress, repick, interact) => writeSlot(session, profile, ed.block,
    (target, wanted) => interact<boolean>('Review slot ' + profile, done =>
      <SlotReview session={session} target={target} wanted={wanted} done={done}/>), progress, repick), result => {
    if (!result) return;
    setCompare({ name: 'Slot ' + result.slot, data: result.data });
    actions.notify(sameConfig(result.data, b) ? 'Readback matches. The two profiles are identical.' :
      'Slot ' + result.slot + ' verified. Primary settings unchanged.');
  });
  return <>
    <div className="stats">{[
      ['Interface', session.source === 'device' ? 'WebHID' : session.source === 'demo' ? 'Simulated' : 'File'],
      ['Device ID', session.productId == null ? '—' : '231D:' + hexId(session.productId)],
      ['Hardware type', '0x' + hexId(typeId(b), 2)], ['Firmware', firmwareText(b)],
      ['Config size', b.length + ' B'], ['Checksum', blockCrcOk(b) ? 'Valid' : 'Invalid'],
    ].map(([label, value]) => <div className="stat" key={label}><div className="v">{value}</div><div className="k">{label}</div></div>)}</div>
    {!t ? <Notice>Open a USB controller to inspect reports and compare its active settings.</Notice> : <>
      <ControllerCheck session={session} actions={actions}/>
      <Metadata session={session} actions={actions} ed={ed} select={setProfile}/>
      {slotsSupported && <ActiveProfile session={session} actions={actions}/>}
      <Recovery session={session} actions={actions}/>
      <Bus session={session} actions={actions}/>
      <section className="panel">
        <div className="spread"><h2>Configuration checks</h2>
          <button className="btn" onClick={() => actions.run(() => compareRam(session), data => setCompare({ name: 'RAM', data }))}><Search/>Compare RAM</button>
        </div>
        <p className="dim">Compare live memory with the last stored settings, excluding unsaved edits.</p>
        {slotsSupported && <>
          <h3>Onboard profile slots <span className="pill unsure">Experimental</span></h3>
          <p className="dim">For XT2 firmware with multiple profiles. Temporarily selects a slot to read it, then returns to slot 0 and verifies that settings match. Use only when slot 0 is active.</p>
          <div className="row">
            <label className="field onboard-slot">Slot
              <select value={profile} onChange={e => setProfile(+e.target.value)}>
                {range(7).map(i => <option key={i} value={i + 1}>{i + 1} · {occupied(i + 1)
                  ? info?.profiles[i + 1] || (info?.slots !== undefined ? 'Stored' : 'Unknown') : 'Empty'}</option>)}
              </select>
            </label>
            <button className="btn" disabled={!occupied(profile) || !!activeRestriction(t)} onClick={() => actions.run(() => readSlot(session, profile), data => setCompare({ name: 'Slot ' + profile, data }))}>Read slot</button>
            <button className="btn" disabled={!!refusal} onClick={write}>Review slot write</button>
          </div>
          <p className="dim">{refusal || 'Write the current draft to the selected slot. The editor keeps its changes.'}</p>
        </>}
        {compare && <>
          <div className="spread"><h3>{compare.name}</h3>
            <div className="row">
              <button className="btn" onClick={() => download(slug(session.name + '-' + compare.name) + '.cfg', cfgEncrypt(compare.data))}><Download/>Export .cfg</button>
              <button className="btn" disabled={sameConfig(ed.block, compare.data)} onClick={() => showLoad(true)}>Import settings</button>
            </div></div>
          {loading && <Modal title={'Import ' + compare.name} onClose={() => showLoad(false)}>
            <Compare session={session} current={ed.block} incoming={{ name: compare.name, block: compare.data }}
              cancel={() => showLoad(false)} load={(name, block) => {
                showLoad(false);
                actions.importProfile(name, block);
              }}/>
          </Modal>}
          {sameConfig(b, compare.data) ? <p className="row"><Check size={16}/>Matches the stored configuration.</p> : <Diff session={session} before={b} after={compare.data}/>}
        </>}
      </section>
      <section className="panel">
        <div className="spread"><h2>Connected modules <span className="pill unsure">Experimental</span></h2>
          <button className="btn" onClick={() => actions.run(() => getUnits(session), setUnits)}>Read units</button>
        </div>
        <p className="dim">Read the connected units and inspect an individual external device slot. Firmware support varies.</p>
        {units && (units.length ? <div className="table-scroll"><table className="lines">
          <thead><tr><th>Unit</th><th>Type</th><th>Axes</th><th>Buttons</th><th>Encoders</th><th>Raw bytes</th></tr></thead>
          <tbody>{units.map(r => <tr key={r.index}><td>{r.index + 1}</td><td>{unitTypes[r.type] ?? ('Type ' + r.type)}</td><td>{r.axes}</td>
            <td>{r.buttons}</td><td>{r.encoders}</td><td><code>{hex(r.raw)}</code></td></tr>)}</tbody>
        </table></div> : <p>No populated units returned.</p>)}
        <div className="row">
          <NumberField label="Module slot" value={index} min={1} max={8} set={select}/>
          <button className="btn" onClick={() => actions.run(() => inspectModule(session, index - 1), setModule)}>Inspect module</button>
        </div>
        {module && <p>Slot {module.slot + 1} · version 0x{hexId(module.version)} {module.buttons !== undefined && <>· {module.buttons} buttons </>}· <code>{hex(module.bytes)}</code></p>}
        {module?.scg && <div className="row"><b>{module.scg.name}</b>
          {module.scg.entries.map(e => <span key={e.name} className="pill">{e.name} · {e.value}</span>)}</div>}
      </section>
      {t instanceof WebHidTransport && <HidView device={t.device}/>}
    </>}
  </>;
}
