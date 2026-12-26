import { useEffect, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { ngBinding, ngUsageIndex, ngUsages } from '../core/v20';
import { NgTravel } from '../core/v20Travel';
import type { WebHidTransport } from '../core/webhid';
import { Notice } from './shared';
import './quick-setup.css';

export function V20AxisWatch({ original, watch, slot, selected, select }: {
  original: Uint8Array; watch: WebHidTransport; slot: number; selected?: number; select: (index: number) => void;
}) {
  const tracker = useMemo(() => new NgTravel(original, watch.inputLayout, slot), [watch, original, slot]);
  const [view, draw] = useState(() => tracker.snapshot(performance.now()));
  const enabled = tracker.unmatched.length + view.axes.length;
  useEffect(() => {
    let raf = 0, last = -Infinity;
    const render = (now: number) => {
      if (now - last < 40) { raf = requestAnimationFrame(render); return; }
      raf = 0;
      last = now;
      tracker.expire(now);
      draw(tracker.snapshot(now));
    };
    render(performance.now());
    const off = watch.onInput((id, data) => {
      if (tracker.sample(id, data) && !raf) raf = requestAnimationFrame(render);
    });
    // The primary joystick may keep sending while an extra report stops.
    const timer = setInterval(() => {
      if (raf || tracker.current === undefined) return;
      const now = performance.now();
      const expired = tracker.expire(now);
      if (expired || last + 400 < now) render(now);
    }, 500);
    return () => { off(); cancelAnimationFrame(raf); clearInterval(timer); };
  }, [watch, tracker]);

  if (view.current === undefined) return <Notice>Waiting for a marked joystick report. Move a control to confirm slot {slot}.</Notice>;
  if (view.current !== slot) return <Notice kind="warn">Slot {view.current} is running. You are editing slot {slot}. Axis readings are hidden until the slots match.</Notice>;
  return <div className="ng-live">
    <div className="spread">
      <div><b>Live slot {slot}</b> · Matched {view.axes.length} of {enabled} enabled outputs</div>
      <button className="btn compact" disabled={!view.axes.length} onClick={() => {
        tracker.clear(); draw(tracker.snapshot(performance.now()));
      }}><RotateCcw/>Clear ranges</button>
    </div>
    {!!view.axes.length && <>
      <small>Select an output to edit it. The range and binding follow the stored profile.</small>
      <div className="ng-travel">{view.axes.map(({ id, index, raw, value, low, high, paused }) => {
        const label = (index + 1) + ' · ' + ngUsages[ngUsageIndex(original, index)];
        return <div className={'ng-reading' + (paused ? ' stopped' : '')} key={index}>
          <div className="spread">
            <button className="link" aria-label={'Edit output ' + label} aria-pressed={selected === index}
              onClick={() => select(index)}>{label}</button>
            <small>Input {ngBinding(index).read(original)} · Report {id}</small>
          </div>
          {raw === undefined ? <small>Waiting for input…</small> : <>
            <div className="setup-track" role="meter" aria-label={'Travel for output ' + (index + 1)}
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={+value.toFixed(1)}
              aria-valuetext={value.toFixed(1) + '%' + (paused ? ' · Paused' : '')}>
              <i style={{ left: low + '%', width: (high - low) + '%' }}/><b style={{ left: value + '%' }}/>
            </div>
            <div className="spread">
              <span>{raw} · {value.toFixed(1)}%</span>
              <small>{paused ? 'Paused' : low.toFixed(1) + '–' + high.toFixed(1) + '%'}</small>
            </div>
          </>}
        </div>;
      })}</div>
    </>}
    {!!tracker.unmatched.length && <details>
      <summary>Unmatched outputs · {tracker.unmatched.length}</summary>
      {tracker.unmatched.map(({ index, name, reason }) => <div className="row" key={index}>
        <button className="link" onClick={() => select(index)}>{index + 1} · {name}</button>
        <small>{reason}</small>
      </div>)}
      <small>Stop watching and choose Test inputs to inspect every report.</small>
    </details>}
    {!enabled && <Notice>The stored profile has no enabled outputs.</Notice>}
  </div>;
}
