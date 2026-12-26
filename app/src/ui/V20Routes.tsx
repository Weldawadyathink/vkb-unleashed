import { useMemo } from 'react';
import type { LiveState } from '../core/input';
import { currentRoute, type ButtonRoutes } from '../core/modifierRoutes';
import { ngAdvanced } from '../core/v20';
import { ngButtonRoutes, ngRoutedOutput } from '../core/v20Buttons';

type Jump = (index: number, tab: number) => void;

export function V20Routes({ block, index, physical, live, jump }: {
  block: Uint8Array; index: number; physical: boolean; live: LiveState | null; jump: Jump;
}) {
  // Reports can arrive much faster than the draft changes.
  const maps = useMemo(() => {
    const result: ButtonRoutes[] = [];
    for (let i = 0; i < 128; i++) {
      const map = ngButtonRoutes(block, i);
      if (map?.routes.length) result.push(map);
    }
    return result;
  }, [block]);
  const line = index + 1;
  const map = physical ? maps.find(m => m.source === line) : undefined;
  const sources = useMemo(() => maps.filter(m => (!physical || m.source !== line) &&
    m.routes.some(r => r.line === line)), [maps, physical, line]);
  if (!map && !sources.length) return null;
  const match = map && currentRoute(map, live);
  const advanced = !!ngAdvanced.read(block);
  return <section className="button-routes ng-routes" aria-label="Modifier outputs">
    {map && <>
      <h3>{map.name} outputs</h3>
      {map.routes.map(r => {
        const to = r.line, valid = to !== null && to >= 1 && to <= 128;
        return <div className="button-route" key={r.label}>
          <div>{r.label}{match === r && <small className="signal-on">Modifiers match</small>}</div>
          {valid ? <button className="link" aria-label={'Go to ' + r.label + ' destination · ' + to}
            onClick={() => jump(to - 1, advanced ? 2 : 0)}>
            Line {to} · {ngRoutedOutput(block, to - 1)}
          </button> : <span className="warn-text">Line {to} · Out of range</span>}
          {valid && <div className="row">
            {live?.after?.has(to) && <span className="pill ok">Virtual on</span>}
            {live?.logical?.has(to) && <span className="pill ok">Logical on</span>}
          </div>}
        </div>;
      })}
      <small>These are draft destinations. Select a line to open its {advanced ? 'virtual function' : 'logical output'}.
        {live && ' Live indicators show the running profile. Other switches can activate the same line.'}</small>
    </>}
    {!!sources.length && <div className="row">
      <h4>Modifier sources</h4>
      {sources.map(m => <button className="btn" key={m.source} onClick={() => jump(m.source - 1, 1)}>
        {m.name} on contact {m.source}
      </button>)}
    </div>}
  </section>;
}
