import { useEffect, useRef, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { firmwareWord } from '../core/block';
import { virtualBus, virtualEncoders } from '../core/device';
import { serviceReport } from '../core/input';
import { CHANNELS, exportDefinition, newDial, suggestDefinition, type Channel, type Dial, type Indicator } from '../core/mobiflight';
import type { Control } from '../core/wiring';
import { download, slug, type Session } from '../session';
import { messageOf, Modal, Notice, Numeric, range, REPO, Toggle } from './shared';
import { Sections } from './Settings';
import './mobiflight.css';

function DialMonitor({ session }: { session: Session }) {
  const [text, show] = useState('Waiting for encoder reports…');
  useEffect(() => {
    let previous: number[] | undefined;
    return session.transport?.onInput?.((id, data) => {
      if (id !== 8 || data[0] !== 0x13) return;
      const packet = serviceReport(data);
      if (packet?.type !== 'encoders') return;
      const old = previous;
      previous = packet.values;
      if (!old || old.length !== previous.length) {
        show(previous.length + ' encoder channels detected. Turn a dial to identify it.');
        return;
      }
      const moved = previous.flatMap((position, i) => {
        const diff = (position - old[i]) << 16 >> 16;
        return diff ? ['Channel ' + i + (diff < 0 ? ' decreased' : ' increased') + ' to ' + position] : [];
      });
      if (moved.length) show(moved.join(' · '));
    });
  }, [session.transport]);
  return <p className="mf-reading" role="status">{text}</p>;
}

const nextIndex = (items: { number: number }[], max: number) =>
  range(max).find(n => !items.some(item => item.number === n));

export function MobiFlight({ session, b, controls, draft, close }: {
  session: Session; b: Uint8Array; controls: Map<number, Control>; draft: boolean; close: () => void;
}) {
  const [data, set] = useState(() => suggestDefinition(b, controls, session.source === 'file' ? '' : session.name, session.productId));
  const [tab, select] = useState(0), [search, find] = useState('');
  const [editing, focus] = useState<number>();
  const scroller = useRef<HTMLDivElement>(null);
  const { inputs, leds, encoders } = data;
  const editLed = (i: number, changes: Partial<Indicator>) =>
    set({ ...data, leds: leds.map((l, j) => i === j ? { ...l, ...changes } : l) });
  const editDial = (i: number, changes: Partial<Dial>) =>
    set({ ...data, encoders: encoders.map((d, j) => i === j ? { ...d, ...changes } : d) });
  const nextDial = nextIndex(encoders, 30), nextLed = nextIndex(leds, 128);
  let result: ReturnType<typeof exportDefinition> | undefined, error = '';
  try { result = exportDefinition(data); } catch (e) { error = messageOf(e); }
  const save = () => {
    if (!result) return;
    download(slug(result.InstanceName).replaceAll('-', '_') + '.joystick.json',
      new TextEncoder().encode(JSON.stringify(result, null, 2)), 'application/json');
  };
  const visible = inputs.filter(r => (tab === 0 ? r.Type === 'Button' : r.Type === 'Axis') &&
    (tab !== 0 || r.Id === editing || (r.Id + ' ' + r.Label).toLowerCase().includes(search.toLowerCase().trim())));
  const end = () => requestAnimationFrame(() => { if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; });
  return <Modal title="MobiFlight definition" onClose={close} wide>
    <p>Export this {draft ? 'draft' : 'configuration'} as a joystick definition. Check the USB name, labels and channel assignments.
      {' '}Changes here only affect the downloaded file.</p>
    {session.source === 'demo' && <Notice>Simulated layout. Use your controller’s actual USB product name and ID for MobiFlight.</Notice>}
    <div className="mf-identity">
      <label>USB product name<input value={data.name} maxLength={126} onChange={e => set({ ...data, name: e.target.value })}/></label>
      <label>Product ID (hex)<input value={data.pid} maxLength={6} placeholder="0200" spellCheck="false"
        onChange={e => set({ ...data, pid: e.target.value })}/></label>
    </div>
    <Sections names={['Buttons', 'Axes', 'Encoders', 'LEDs']} label="Definition sections" selected={tab}
      select={n => { select(n); if (scroller.current) scroller.current.scrollTop = 0; }}/>
    {tab < 2 && <>
      <div className="spread">
        {tab === 0 ? <input type="search" placeholder="Find label or button" aria-label="Find label or button" value={search}
          onChange={e => { focus(undefined); find(e.target.value); }}/> : <span className="dim small">Visible axes with HID usages 48–55</span>}
        <div className="row">{[true, false].map(enabled => <button key={+enabled} className="link" disabled={!visible.length}
          onClick={() => set({ ...data, inputs: inputs.map(r => visible.includes(r) ? { ...r, enabled } : r) })}>
          {enabled ? 'Select shown' : 'Clear shown'}</button>)}</div>
      </div>
      <div className="mf-list" key={tab} ref={scroller}>
        {!visible.length && <p className="dim">No matching inputs.</p>}
        {visible.map(r => {
          const name = (tab ? 'Usage ' : 'Button ') + r.Id;
          return <div className="mf-input" key={name}>
            <Toggle label={name} checked={r.enabled} set={enabled => set({ ...data, inputs: inputs.map(v => v === r ? { ...v, enabled } : v) })}/>
            <input value={r.Label} aria-label={name + ' label'} maxLength={140} onFocus={() => focus(tab ? undefined : r.Id)}
              onChange={e => set({ ...data, inputs: inputs.map(v => v === r ? { ...v, Label: e.target.value, enabled: true } : v) })}/>
          </div>;
        })}
      </div>
      {tab === 0 && <p className="small">Known routes start selected. Check controls that depend on timing, controller logic or virtual controllers.</p>}
    </>}
    {tab === 2 && <>
      <p>Use firmware 2.18.5 or later. In Device settings → USB &amp; keys, enable the virtual bus and external encoder virtualization.
        Channel numbers start at zero. Turn each dial to verify its channel before including it.</p>
      <div className="row">
        <span className="pill">Virtual bus {virtualBus.read(b) ? 'on' : 'off'}</span>
        <span className="pill">External encoders {firmwareWord(b) < 0x2185 ? 'unsupported' : virtualEncoders.read(b) ? 'on' : 'off'}</span>
      </div>
      {session.source === 'device' && <DialMonitor session={session}/>}
      <div className="mf-list" ref={scroller}>
        {encoders.map((d, i) => <div className="mf-channel" key={i}>
          <div className="row">
            <Toggle label="Channel" checked={d.enabled} set={enabled => editDial(i, { enabled })}/>
            <Numeric value={d.number} label={'Channel number ' + (i + 1)} max={29} set={number => editDial(i, { number })}/>
          </div>
          <input aria-label={'Decrease ' + (i + 1)} maxLength={140} value={d.decrease} onChange={e => editDial(i, { decrease: e.target.value })}/>
          <input aria-label={'Increase ' + (i + 1)} maxLength={140} value={d.increase} onChange={e => editDial(i, { increase: e.target.value })}/>
        </div>)}
      </div>
      {nextDial !== undefined && <button className="btn" onClick={() => {
        set({ ...data, encoders: [...encoders, newDial(nextDial)] }); end();
      }}><Plus/>Add encoder</button>}
    </>}
    {tab === 3 && <>
      <p>Check LED addresses and colors against your modules. Use the lighting tool to test a lamp before adding it.</p>
      <div className="mf-list" ref={scroller}>
        {leds.map((l, i) => <div className="mf-channel" key={i}>
          <div className="row">
            <Toggle label="LED" checked={l.enabled} set={enabled => editLed(i, { enabled })}/>
            <Numeric value={l.number} label={'LED number ' + (i + 1)} max={127} set={number => editLed(i, { number })}/>
          </div>
          <input aria-label={'LED label ' + (i + 1)} maxLength={100} value={l.label} onChange={e => editLed(i, { label: e.target.value })}/>
          <select aria-label={'LED type ' + (i + 1)} value={l.channel} onChange={e => editLed(i, { channel: e.target.value as Channel })}>
            {Object.keys(CHANNELS).map(k => <option key={k}>{k}</option>)}
          </select>
        </div>)}
      </div>
      {nextLed !== undefined && <button className="btn" onClick={() => {
        set({ ...data, leds: [...leds, { number: nextLed, label: 'LED ' + nextLed, channel: 'RGB', enabled: true }] }); end();
      }}><Plus/>Add LED</button>}
    </>}
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="spread">
      <div>{result && <p>{result.Inputs.length} inputs · {result.Outputs.length} output channels</p>}
        <a className="link" href={REPO + '/blob/master/docs/MOBIFLIGHT.md'} target="_blank" rel="noreferrer">Installation instructions</a></div>
      <button className="btn primary" disabled={!result} onClick={save}><Download/>Save .joystick.json</button>
    </div>
  </Modal>;
}
