import { useEffect, useState } from 'react';
import { Activity, Radio } from 'lucide-react';
import { ErrorStatistics, sensorBand, type Level } from '../core/errorStatistics';
import { extDevice } from '../core/schema';
import { enableStatistics, readSensorLevels } from '../maintenance';
import type { Session } from '../session';
import type { DeviceActions } from './operations';
import { Notice, range } from './shared';

type Stats = ReturnType<ErrorStatistics['snapshot']>;

function SensorLevel({ n }: { n: Level }) {
  const band = sensorBand(n);
  return <span className={'pill ' + band}>{n ?? '—'}{band === 'high' && ' high'}</span>;
}

function Stream({ stats, block, reset }: { stats: Stats; block: Uint8Array; reset: () => void }) {
  const [view, select] = useState<'value' | 'peak' | 'mean'>('value');
  const level = (n: Level) => n === null ? null : view === 'mean' ? Number(n.toFixed(1)) : n;
  return <>
    {stats.stale && <Notice kind="warn">No new statistics for 2.5 seconds. Showing the last readings.</Notice>}
    <div className="spread">
      <div className="seg">{(['value', 'peak', 'mean'] as const).map((id, i) =>
        <button key={id} className={view === id ? 'on' : ''} aria-pressed={view === id} onClick={() => select(id)}>
          {['Latest', 'Peak', 'Average'][i]}
        </button>)}
      </div>
      <small>{stats.count.toLocaleString()} reports · <button className="link" onClick={reset}>Reset statistics</button></small>
    </div>
    <div className="table-scroll"><table className="lines">
      <thead><tr><th>Channel</th><th>Sensor error level</th><th>Module</th><th>Bus errors</th>
        {view === 'value' && stats.positions && <th>Raw position</th>}
      </tr></thead>
      <tbody>{range(8).map(i => {
        const errors = level(stats.modules[i][view]);
        return <tr key={i}>
          <td>{i + 1}</td><td><SensorLevel n={level(stats.sensors[i][view])}/></td>
          <td>{extDevice(block, i).name}</td><td>{errors === null ? '—' : errors + '%'}</td>
          {view === 'value' && stats.positions && <td>{stats.positions[i]}</td>}
        </tr>;
      })}</tbody>
    </table></div>
    {view !== 'value' && <small>Since monitoring began or the last reset. Missing readings are excluded.</small>}
  </>;
}

export function Bus({ session, actions }: { session: Session; actions: DeviceActions }) {
  const [stream, refresh] = useState<Stats>();
  const [sample, setSample] = useState<Level[]>();
  const [requested, setRequested] = useState(false);
  const [epoch, reset] = useState(0);
  const transport = session.transport;

  useEffect(() => { setSample(undefined); setRequested(false); }, [transport]);
  useEffect(() => {
    refresh(undefined);
    if (!transport?.onInput) return;
    const stats = new ErrorStatistics();
    let paint: number | undefined, stale: number | undefined;
    const draw = () => {
      paint = undefined;
      window.clearTimeout(stale);
      const snapshot = stats.snapshot(performance.now());
      refresh(snapshot);
      if (snapshot.count && !snapshot.stale) stale = window.setTimeout(draw, 2510);
    };
    const off = transport.onInput((id, bytes) => {
      if (id !== 8 || !stats.accept(id, bytes, performance.now()) || paint !== undefined) return;
      window.clearTimeout(stale);
      paint = window.setTimeout(draw, 100);
    });
    return () => { off(); window.clearTimeout(paint); window.clearTimeout(stale); };
  }, [transport, epoch]);

  return <section className="panel bus-statistics">
    <div className="spread"><h2>Sensor and bus errors</h2>
      <div className="row">
        <button className="btn" onClick={() => {
          setSample(undefined);
          void actions.run(() => readSensorLevels(session), setSample);
        }}><Activity/>Read sensors once</button>
        <button className="btn" onClick={() => actions.run(() => enableStatistics(session), () => setRequested(true))}>
          <Radio/>Request statistics
        </button>
      </div>
    </div>
    <p className="dim">Read one sample or request a stream until the controller restarts. A dash means no reading. A level of 0 means no errors reported.</p>
    {sample && <div>
      <b>One-time sample</b>
      <div className="row">{sample.map((n, i) => <span key={i}>Sensor {i + 1} <SensorLevel n={n}/></span>)}</div>
    </div>}
    {stream?.count ? <Stream stats={stream} block={session.original} reset={() => reset(n => n + 1)}/> :
      requested && <Notice>Request acknowledged. Waiting for service report 0x08, subtype 0x05.</Notice>}
    {stream?.encoders && <p>Encoder positions <code>{stream.encoders.join(' · ')}</code></p>}
  </section>;
}
