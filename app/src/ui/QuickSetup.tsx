import { memo, useEffect, useId, useMemo, useState } from 'react';
import { ArrowRight, Crosshair, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { Editor } from '../App';
import { OutputRange } from '../core/deadzones';
import { axisInfo } from '../core/input';
import type { Transport } from '../core/protocol';
import { movedAxes, quickAxes, quickTravel } from '../core/quickSetup';
import type { Session } from '../session';
import { DeadzoneTuner } from './DeadzoneTuner';
import { DemoPad } from './DemoPad';
import { SettingRow } from './Settings';
import { Notice } from './shared';
import './quick-setup.css';

type Reading = ReturnType<typeof quickTravel>;
type Axis = ReturnType<typeof quickAxes>[number];

function useTravel(transport: Transport | undefined, original: Uint8Array) {
  const [reset, begin] = useState(0);
  const [travel, draw] = useState<Reading>([]);
  const [paused, pause] = useState(false);
  useEffect(() => {
    draw([]); pause(false);
    if (!transport?.onInput) return;
    const range = new OutputRange();
    let raf = 0, lastDraw = -Infinity, lastSample = -Infinity, stopped = false;
    const render = (now: number) => {
      if (now - lastDraw < 40) { raf = requestAnimationFrame(render); return; }
      lastDraw = now;
      raf = 0;
      draw(quickTravel(original, range));
    };
    // Sample every complete input. Bound UI work to 25 frames per second,
    // and avoid rendering identical reports from a stationary controller.
    const off = transport.onInput((id, bytes) => {
      if (id !== 1 || bytes.length < 32) return;
      lastSample = performance.now();
      if (stopped) { stopped = false; pause(false); }
      if (range.sample(id, bytes) && !raf) raf = requestAnimationFrame(render);
    });
    const timer = setInterval(() => {
      if (!stopped && range.count && performance.now() - lastSample > 1500) {
        stopped = true; pause(true);
      }
    }, 500);
    return () => { clearInterval(timer); cancelAnimationFrame(raf); off(); };
  }, [transport, original, reset]);
  return { travel, paused, clear: () => begin(n => n + 1) };
}

function focusAxis(scope: string, n: number) {
  const el = document.getElementById(scope + n);
  if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center' }); }
}

function Meter({ n, value, paused }: { n: number; value: Reading[number]; paused: boolean }) {
  if (!value) return <small>{n >= 8 ? 'No live channel' : 'No matching range'}</small>;
  const { low, high } = value;
  return <div className={'setup-travel' + (paused ? ' stopped' : '')}>
    <div><b>{value.value.toFixed(1)}%</b><small>{low.toFixed(1)}–{high.toFixed(1)}%</small></div>
    <div className="setup-track" role="meter" aria-label={'Travel for axis ' + (n + 1)} aria-valuemin={0}
      aria-valuemax={100} aria-valuenow={+value.value.toFixed(1)}>
      <i style={{ left: low + '%', width: (high - low) + '%' }}/><b style={{ left: value.value + '%' }}/>
    </div>
  </div>;
}

const Fields = memo(function Fields({ axis, ed, scope }: { axis: Axis; ed: Editor; scope: string }) {
  const { n, info, link, linked, invert, low, high } = axis;
  return <>
    <div className="setup-label">
      <button className="link" onClick={() => ed.go('axes', n)} aria-label={'Open axis ' + (n + 1)}>
        {n + 1} · {info.name}<ArrowRight size={14}/>
      </button>
      <small>Sensor {info.sensor + 1}{!info.visible && ' · Hidden'}</small>
    </div>
    <div className="setup-fields">
      <SettingRow ed={ed} def={invert}/>
      {low ? <SettingRow ed={ed} def={low}/> : linked && link !== null ?
        <button className="link" onClick={() => focusAxis(scope, link)}>Shared with {link + 1}</button> :
        <button className="link" onClick={() => ed.go('axes', n)}>Check pairing</button>}
      <SettingRow ed={ed} def={high}/>
    </div>
  </>;
});

export function QuickSetup({ ed, session, active }: { ed: Editor; session: Session; active: boolean }) {
  const scope = useId() + '-output-';
  const b = ed.block, original = ed.original;
  const rows = useMemo(() => quickAxes(b), [b]);
  const [tune, open] = useState(false);
  const hasInput = !!session.transport?.onInput && active;
  const { travel, paused, clear } = useTravel(active ? session.transport : undefined, original);
  const moved = movedAxes(travel);
  return <div className="quick-setup">
    <div className="spread">
      <p className="intro">Set the direction and deadzones of enabled axes. Use Review to check your draft.</p>
      {hasInput && <button className="btn" onClick={() => ed.go('calibrate')}><Crosshair/>Guided calibration</button>}
    </div>
    <DemoPad session={session}/>
    <section className="panel">
      <div className="spread">
        <h2>{hasInput ? 'Travel and deadzones' : 'Direction and deadzones'}</h2>
        <div className="row">
          {hasInput && <button className="btn" onClick={clear}><RotateCcw/>Clear ranges</button>}
          <button className="btn" onClick={() => open(true)} disabled={!rows.length}><SlidersHorizontal/>Tune deadzones</button>
        </div>
      </div>
      {hasInput ? <>
        <p className="dim">Clear ranges, then move one control. The bars show the current output and observed range for channels 1–8.
          Your edits take effect after writing and restarting.</p>
        <div className="setup-movement">
          {paused ? <small role="status">No recent reports. Showing the last readings.</small> :
            !travel.length ? <small>Waiting for joystick reports…</small> : <>
              <small>Moved at least 5%</small>
              {moved.length ? moved.map(({ n }) => <button key={n} className="pill" disabled={!rows.some(r => r.n === n)}
                onClick={() => focusAxis(scope, n)}>{n + 1} · {axisInfo(original, n).name}</button>) : <small>None yet</small>}
            </>}
        </div>
      </> : <p className="dim">{session.transport ? 'Live travel is paused.' : 'Offline profile. Live travel and calibration are available with a connected controller.'}</p>}
      {!rows.length && <Notice>There are no enabled outputs. <button className="link" onClick={() => ed.go('axes')}>Configure axes</button></Notice>}
      <div className={'setup-list' + (hasInput ? ' meters' : '')}>{rows.map(axis =>
        <div className="setup-axis" role="group" tabIndex={-1} id={scope + axis.n} key={axis.n}
          aria-label={'Output ' + (axis.n + 1) + ' · ' + axis.info.name}>
          <Fields axis={axis} ed={ed} scope={scope}/>
          {hasInput && <div className="setup-meter"><Meter n={axis.n} value={travel[axis.n]} paused={paused}/></div>}
        </div>)}</div>
      <p className="dim">Deadzones range from 0% to 25%. Centre applies around neutral. Ends affects both extremes.
        Non-centred axes have separate low and high values. Choose an axis name for advanced settings.</p>
    </section>
    <div className="row">
      <button className="btn" onClick={() => ed.go('axes')}>All axis settings<ArrowRight/></button>
      {hasInput && <button className="btn" onClick={() => ed.go('live')}>Test inputs<ArrowRight/></button>}
    </div>
    {tune && rows.length > 0 && <DeadzoneTuner ed={ed} output={rows[0].n} transport={active ? session.transport : undefined} close={() => open(false)}/>}
  </div>;
}
