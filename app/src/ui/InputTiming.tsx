import { memo, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { Tester } from '../core/tester';
import { INTERVAL_BOUNDS } from '../core/timing';
import { download } from '../session';
import { hexId, Notice } from './shared';

const ms = (n: number) => n.toFixed(2) + ' ms';
const intervalLabel = (n: number) => n === 0 ? 'Under ' + INTERVAL_BOUNDS[0] :
  n === INTERVAL_BOUNDS.length ? '≥ ' + INTERVAL_BOUNDS[n - 1] :
  INTERVAL_BOUNDS[n - 1] + ' – <' + INTERVAL_BOUNDS[n];

/** Limit sorting and chart redraws independently from incoming HID reports. */
export const TimingPanel = memo(function TimingPanel({ test, stamp }: { test: Tester; stamp: number }) {
  const [choice, choose] = useState<number>();
  const ids = Array.from(test.timing.keys());
  const id = choice ?? ids[0];
  const stream = test.timing.get(id);
  const summary = useMemo(() => stream?.summary(), [stream, stamp]);
  const usb = test.source === 'USB';
  return <section className="panel timing-panel">
    <div className="spread">
      <h2>{usb ? 'USB delivery timing' : 'Game input sampling'}</h2>
      <div className="row">
        {usb && ids.length > 0 && <select value={id} aria-label="Timing report" onChange={e => choose(Number(e.target.value))}>
          {ids.map(i => <option key={i} value={i}>Report 0x{hexId(i, 2)}</option>)}
        </select>}
        <button className="btn" disabled={!summary} onClick={() => {
          if (!stream) return;
          const file = 'vkb-timing-' + (usb ? 'report-' + hexId(id, 2) : 'gamepad') + '.csv';
          download(file, new TextEncoder().encode(stream.csv(id)), 'text/csv');
        }}><Download/>Export intervals</button>
      </div>
    </div>
    <p className="dim">{usb ? 'Times between deliveries of the same USB input report to this app. Some devices only send changes. A long interval alone cannot prove a dropped report.' :
      'Times between samples taken by this window. The display refresh rate and app workload affect the result.'} Pauses and time in a hidden tab are excluded.</p>
    {!summary ? <Notice>Waiting for two readings from the same source. Move an axis or press a control.</Notice> :
      <div className="timing-layout">
        <div>
          <h3>Since reset</h3>
          <small>{summary.count.toLocaleString()} measured intervals</small>
          <dl className="timing-stats">
            <div><dt>Mean rate</dt><dd>{summary.mean > 0 ? (1000 / summary.mean).toFixed(1) + ' Hz' : '—'}</dd></div>
            <div><dt>Mean interval</dt><dd>{ms(summary.mean)}</dd></div>
            <div><dt>Shortest</dt><dd>{ms(summary.min)}</dd></div>
            <div><dt>Longest</dt><dd>{ms(summary.max)}</dd></div>
            <div><dt>Jitter</dt><dd>{ms(summary.deviation)}</dd></div>
            <div><dt>At least 50 ms</dt><dd>{summary.long.toLocaleString()}</dd></div>
          </dl>
          <small>Jitter is the standard deviation of the measured intervals. These numbers include scheduling delays on this computer.</small>
        </div>
        <div>
          <h3>Recent intervals</h3>
          <small>Last {summary.recent.toLocaleString()} · Median {ms(summary.median)} · 95th percentile {ms(summary.p95)} · 99th percentile {ms(summary.p99)}</small>
          <table aria-label="Interval distribution" className="timing-chart">
            <thead><tr><th>Time (ms)</th><th>Share</th><th>Count</th></tr></thead>
            <tbody>{summary.bands.map((count, i) => {
              const ratio = count / summary.recent;
              return <tr key={i}>
                <td>{intervalLabel(i)}</td>
                <td><div><span aria-hidden="true"><i style={{ width: (ratio * 100) + '%' }}/></span>{(ratio * 100).toFixed(1)}%</div></td>
                <td>{count}</td>
              </tr>;
            })}</tbody>
          </table>
          <small>Export saves these recent intervals without any axis values or button presses.</small>
        </div>
      </div>}
  </section>;
});
