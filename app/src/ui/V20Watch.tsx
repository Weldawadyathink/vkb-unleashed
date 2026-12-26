import type { LiveState } from '../core/input';
import type { WebHidTransport } from '../core/webhid';
import { Logic } from './Logic';
import type { LogicSelection } from './LogicConnections';
import { Notice } from './shared';
import { useLive } from './useLive';

export type V20Watch = { watch?: WebHidTransport; slot?: number };

export function useWatchedLines(watch?: WebHidTransport) {
  const live = useLive(watch ? { transport: watch } : null, 0, 'v20');
  return watch && live?.tail ? live : null;
}

type Open = (index: number, tab: number) => void;

function Activity({ title, lines, show }: { title: string; lines?: Set<number> | null; show: (n: number) => void }) {
  return <div className="row ng-activity">
    <span className="dim">{title}</span>
    {!lines ? <small>Waiting</small> : !lines.size ? <small>None</small> : <>
      {[...lines].slice(0, 8).map(n => <button className="link" key={n} aria-label={'Open active ' + title.toLowerCase() + ' ' + n}
        onClick={() => show(n - 1)}>{n}</button>)}
      {lines.size > 8 && <small>+{lines.size - 8}</small>}
    </>}
  </div>;
}

export function V20Activity({ live, slot, open }: { live: LiveState | null; slot?: number; open: Open }) {
  if (!live) return <Notice>Waiting for a marked joystick report. Press a button or move a control. Some interfaces only expose game outputs.</Notice>;
  const current = live.activeSlot;
  const last = live.monitor.lastPress;
  return <div className="ng-live">
    {current !== slot && <Notice kind="warn">{current === undefined ? 'Running slot unconfirmed.' : 'Slot ' + current + ' is running.'} You are editing slot {slot}. Check the running profile before matching assignments.</Notice>}
    <div className="row">
      {current !== undefined && <b>Live slot {current}</b>}
      {live.shift1 && <span className="pill ok">Shift 1</span>}
      {live.shift2 && <span className="pill ok">Shift 2</span>}
      {live.subShifts.map(n => <span className="pill ok" key={n}>SubShift {n}</span>)}
      {last ? <button className="link" onClick={() => open(last.control - 1, 1)}>Last contact {last.control}</button> :
        <small>Press a switch to identify its physical contact.</small>}
    </div>
    <div className="row" aria-label="Live button activity">
      <Activity title="Physical" lines={live.lines} show={n => open(n, 1)}/>
      <Activity title="Virtual" lines={live.after} show={n => open(n, 2)}/>
      <Activity title="Logical" lines={live.logical} show={n => open(n, 0)}/>
    </div>
  </div>;
}

export function V20Logic({ watch, slot, ...props }: Omit<LogicSelection, 'live'> & V20Watch) {
  const live = useWatchedLines(watch);
  return <>
    {watch && <V20Activity live={live} slot={slot} open={(n, tab) => props.line(n, [2, 0, 1][tab])}/>}
    <Logic {...props} live={live}/>
  </>;
}
