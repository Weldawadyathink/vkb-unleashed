import type { Session } from '../session';
import { axisInfo } from '../core/input';
import { useTravel } from './useTravel';

/** The configuration read from hardware determines the mapping. A pending
 * reassignment in the draft must never relabel live brake or sensor data. */
export function ExtraBars({ session, channels }: { session: Session; channels?: number[] }) {
  const { travel, paused, sources } = useTravel(session.transport, session.original, true);
  if (!sources) return null;
  const axes = Array.from(sources.keys()).filter(n => n >= 8 && sources[n] && (!channels || channels.includes(n)));
  if (!axes.length) return null;
  return <div className="axis-bars">
    {axes.map(n => {
      const value = travel[n], stopped = !!(paused & (1 << n));
      const label = (n + 1) + ' · ' + axisInfo(session.original, n).name;
      return <div key={n}>
        <small>Report {sources[n]} · {channels ? 'Stored brake output' : 'Joystick output'}{stopped && ' · Paused'}</small>
        {!value ? <div className="dim">{label} · Waiting for input…</div> :
          <div className={'signal' + (stopped ? ' disabled' : '')}>
            <span>{label}</span>
            <span className="meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={+value.value.toFixed(1)} aria-valuetext={value.value.toFixed(1) + '%' + (stopped ? ' · Paused' : '')}>
              <i style={{ left: value.low + '%', width: (value.high - value.low) + '%', background: 'var(--accent-2)' }}/>
              <b style={{ width: value.value + '%', background: 'var(--accent-2)' }}/>
            </span><code>{value.raw}</code><small>{value.value.toFixed(1)}%</small>
          </div>}
      </div>;
    })}
  </div>;
}
