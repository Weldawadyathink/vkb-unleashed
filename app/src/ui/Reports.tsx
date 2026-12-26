import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { inspectValue, u16, type LiveState } from '../core/input';
import { hexId, NumberField, Numeric, Toggle } from './shared';
import { hex } from '../core/bytes';

interface Probe { at: number; size: number; signed: boolean; little: boolean }
const defaults: Probe = { at: 0, size: 2, signed: false, little: true };
const labels: Record<number, string> = { 1: 'Joystick', 8: 'Service', 9: 'Keyboard', 11: 'Virtual bus', 12: 'Button layers', 18: 'Consumer control' };

export function Reports({ live }: { live: LiveState }) {
  const [id, select] = useState(1);
  const [probes, setProbes] = useState<Probe[]>([defaults]);
  const [offset, setOffset] = useState(0);
  const [bits, setBits] = useState(false);
  const { packets, service } = live.monitor;
  const report = packets.get(id) ?? [...packets.values()][0];
  if (!report) return null;
  const change = (i: number, p: Partial<Probe>) => setProbes(probes.map((f, n) => i === n ? { ...f, ...p } : f));
  const keyboard = packets.get(9), consumer = packets.get(18);
  return <>
    <section className="panel">
      <div className="spread"><h2>HID input reports</h2>
        <select aria-label="Report ID" value={report.id} onChange={e => { select(+e.target.value); setOffset(0); }}>
          {[...packets.values()].map(p => <option key={p.id} value={p.id}>0x{hexId(p.id, 2)} · {labels[p.id] ?? 'Other'} · {p.count}</option>)}
        </select>
      </div>
      <div className="spread">
        <NumberField label="Byte offset" value={offset} set={setOffset} max={report.bytes.length - 1}/>
        <Toggle label="Binary" checked={bits} set={setBits}/>
        <small>{report.bytes.length} bytes · excludes report ID</small>
      </div>
      <pre className="packets">{Array.from({ length: Math.max(0, Math.ceil((report.bytes.length - offset) / (bits ? 4 : 16))) }, (_, line) => {
        const width = bits ? 4 : 16, from = offset + width * line;
        const row = report.bytes.subarray(from, from + width);
        return <div key={line}><code>{hexId(from, 3)}  </code>{bits ? Array.from(row, n => n.toString(2).padStart(8, '0')).join(' ') : hex(row)}</div>;
      })}</pre>
      <div className="spread"><h3>Inspect values</h3>
        <button className="btn" disabled={probes.length >= 12} onClick={() => setProbes([...probes, { ...defaults, at: offset }])}><Plus/>Add field</button>
      </div>
      {probes.map((p, i) => <div key={i} className="probe">
        <label className="row">Offset <Numeric label={'Field ' + (i + 1) + ' offset'} value={p.at} max={1023} set={n => change(i, { at: n })}/></label>
        <select aria-label={'Field ' + (i + 1) + ' width'} value={p.size} onChange={e => change(i, { size: +e.target.value })}>
          {[1, 2, 4].map(k => <option key={k} value={k}>{k * 8} bits</option>)}
        </select>
        <Toggle label="Signed" checked={p.signed} set={v => change(i, { signed: v })}/>
        <Toggle label="Little endian" disabled={p.size === 1} checked={p.little} set={v => change(i, { little: v })}/>
        <code>{inspectValue(report.bytes, p.at, p.size, p.signed, p.little) ?? 'Out of range'}</code>
        <button className="icon-btn" aria-label={'Remove field ' + (i + 1)} onClick={() => setProbes(probes.filter((_, n) => n !== i))}><Trash2/></button>
      </div>)}
    </section>
    <section className="panel">
      <h2>Service reports</h2>
      <p className="dim">Encoders and raw sensors appear when the device supplies them. To request bus and sensor error statistics, use Diagnostics.</p>
      {service.encoders && <p>Encoder positions <code>{service.encoders.values.join(' · ')}</code> · sequence {service.encoders.sequence}</p>}
      {service.sensors && <p>Raw sensors <code>{service.sensors.values.join(' · ')}</code></p>}
      {service.bus && <p>Sensor error levels <code>{service.bus.sensors.map(n => n ?? '—').join(' · ')}</code></p>}
      {keyboard && <p>Keyboard modifiers <code>0x{hexId(keyboard.bytes[0], 2)}</code> · keys <code>{hex(keyboard.bytes.slice(1, 17).filter(Boolean)) || 'None'}</code></p>}
      {consumer && consumer.bytes.length >= 2 && <p>Consumer usage <code>0x{hexId(u16(consumer.bytes, 0))}</code></p>}
    </section>
  </>;
}
