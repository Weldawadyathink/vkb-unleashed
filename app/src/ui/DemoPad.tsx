import { memo, useEffect, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { MockStick } from '../core/mock';
import type { Session } from '../session';
import { axisInfo } from '../core/input';
import { range } from './shared';
import { wiring } from '../core/wiring';

export const DemoPad = memo(function DemoPad({ session, expanded = false }: { session: Session; expanded?: boolean }) {
  if (!(session.transport instanceof MockStick)) return null;
  return <Pad stick={session.transport} expanded={expanded} session={session}/>;
});

function Pad({ stick, expanded, session }: { stick: MockStick; expanded: boolean; session: Session }) {
  const [sweep, setSweep] = useState(false);
  const [show, setShow] = useState(expanded);
  const [chosen, select] = useState(1);
  const [, refresh] = useState(0);
  const emit = () => { stick.report(); refresh(n => n + 1); };
  const clear = () => {
    stick.held.clear();
    stick.axes.forEach((_, i) => { stick.axes[i] = axisInfo(stick.flash, i).centred ? 0.5 : 0; });
    stick.report();
  };
  useEffect(() => () => clear(), [stick]);
  useEffect(() => {
    if (!sweep || !show) return;
    const start = performance.now();
    const loop = setInterval(() => {
      const t = (performance.now() - start) / 1000;
      for (let n = 0; n < 8; n++) stick.axes[n] = (1 + Math.sin(t * (2 + n / 3) + n)) / 2;
      emit();
    }, 33);
    return () => { clearInterval(loop); clear(); };
  }, [sweep, show, stick]);
  const controls = useMemo(() => wiring(stick.flash, session.productId, session.labels, session.layout, session.names),
    [stick.flash, session.productId, session.labels, session.layout, session.names]);
  const toggle = (line: number) => {
    if (stick.held.has(line)) stick.held.delete(line); else stick.held.add(line);
    emit();
  };
  const quick = useMemo(() => {
    const main = [...controls].filter(([, c]) => ['trigger.1', 'trigger.2', 'a2', 'a3.up', 'a3.right', 'b1', 'd1'].includes(c.key));
    return (main.length > 2 ? main : [...controls].slice(0, 7)).map(([line]) => line);
  }, [controls]);
  const rudder = stick.model === 'rudder';
  const options = useMemo(() => show && range(128).map(i =>
    <option key={i} value={i + 1}>{i + 1} · {controls.get(i + 1)?.name ?? 'Unnamed'}</option>), [controls, show]);
  return <div className="demo-pad">
    <button className="spread demo-handle" aria-expanded={show} onClick={() => { setShow(!show); setSweep(false); clear(); }}>
      <b>Demo controls</b><span>{show ? 'Hide' : 'Simulate input'} <ChevronDown size={15}/></span>
    </button>
    {show && <>
      <div className="axis-sliders">{range(8).map(i => {
        const a = axisInfo(stick.flash, i);
        return a.enabled && (!rudder || i === 0) && <label key={i}>{i + 1} · {rudder ? 'Yaw' : a.name}
          <input type="range" disabled={sweep} min="0" max="1000" value={Math.round(stick.axes[i] * 1000)}
            onChange={e => { stick.axes[i] = +e.target.value / 1000; emit(); }}/>
        </label>;
      })}</div>
      <div className="row">
        <button className="btn" onClick={() => setSweep(!sweep)}>{sweep ? 'Stop sweep' : 'Sweep axes'}</button>
        {[...new Set([...quick, ...stick.held])].map(l =>
          <button key={l} aria-pressed={stick.held.has(l)} className={'btn ' + (stick.held.has(l) ? 'primary' : '')}
            onClick={() => toggle(l)}>{controls.get(l)?.name ?? 'Line ' + l}</button>)}
        <button className="btn ghost" onClick={() => { clear(); setSweep(false); emit(); }}>Release all</button>
      </div>
      <div className="row demo-contacts">
        <select aria-label="Simulated contact" value={chosen} onChange={e => select(+e.target.value)}>
          {options}
        </select>
        <button className="btn" onClick={() => toggle(chosen)}>{stick.held.has(chosen) ? 'Release' : 'Press'} line {chosen}</button>
      </div>
      <small>{rudder ? 'Press Linked brake and move yaw to preview differential braking on Y and Z.' :
        'Toggle simulated contacts or move the sliders. This demo approximates basic button and shift mappings.'}</small>
    </>}
  </div>;
}
