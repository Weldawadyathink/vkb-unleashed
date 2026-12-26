import { useMemo } from 'react';
import { buttonRoutes, currentRoute, routeDescription } from '../core/buttonRoutes';
import type { LiveState } from '../core/input';
import { logicSignals } from '../core/logic';
import { signalLabel } from '../core/logicGraph';
import { Notice } from './shared';

export function ButtonRoutes({ block, index, live, select, record }: {
  block: Uint8Array; index: number; live: LiveState | null; select: (n: number) => void; record: (n: number) => void;
}) {
  const maps = useMemo(() => buttonRoutes(block), [block]);
  const line = index + 1;
  const incoming = useMemo(() => Array.from(maps.values()).filter(m =>
    m.source !== line && m.routes.some(r => r.line === line)), [line, maps]);
  const map = maps.get(line);
  if (!map && !incoming.length) return null;
  const match = map && currentRoute(map, live);
  const raw = map?.modal && map.modal <= 4 ? live?.switches?.[map.modal - 1] : undefined;
  return <section className="panel button-routes" aria-label="Modifier outputs">
    {map && <>
      <div className="spread">
        <h3>{map.name} outputs</h3>
        {map.records.map(i => <button className="link" key={i} onClick={() => record(i)}>Open Boolean record {i + 1}</button>)}
      </div>
      {map.issues.map(note => <Notice kind="warn" key={note}>{note}</Notice>)}
      {map.records.length === 1 && <p className="dim">Modal switch {map.modal}
        {logicSignals(block, map.records[0]).map(s => ' · ' + s.name + ' from ' + signalLabel(s))}
        {raw !== undefined && ' · Reported value ' + raw}</p>}
      {map.routes.map(r => {
        const to = r.line, desc = routeDescription(block, to);
        const valid = to !== null && to <= 128;
        return <div className="button-route" key={r.label}>
          <div>{r.label}{match === r && <small className="signal-on">Modifiers match</small>}</div>
          {valid ? to === line ? <strong>{desc}</strong> :
            <button className="link" onClick={() => select(to - 1)}>{desc}</button> : <span className="warn-text">{desc}</span>}
          {valid && <div className="row">
            {live?.after?.has(to) && <span className="pill ok">Virtual on</span>}
            {live?.logical?.has(to) && <span className="pill ok">Logical on</span>}
          </div>}
        </div>;
      })}
      {!!map.routes.length && <small>These assignments follow the draft. {live
        ? 'Live indicators come from the running profile. Other switches can activate the same output.'
        : 'Select a destination to edit its logical output.'}</small>}
    </>}
    {!!incoming.length && <div className="row">
      <h4>Also used by</h4>
      {incoming.map(m => <button className="btn" key={m.source} onClick={() => select(m.source - 1)}>
        {m.name} on line {m.source}
      </button>)}
    </div>}
  </section>;
}
