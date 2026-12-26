import { ArrowRight, RotateCcw } from 'lucide-react';
import type { Editor } from '../App';
import { hex } from '../core/bytes';
import { ngAdvanced, ngLine } from '../core/v20';
import { ngFunction, ngLabel } from '../core/v20Buttons';
import { ngGripPlan } from '../core/v20Grip';
import type { routingPlan } from '../core/v20Routing';
import { Settings } from './Settings';
import { Issues } from './shared';

export function V20Grip({ ed, routes, open }: {
  ed: Pick<Editor, 'block' | 'original' | 'edit'>; routes: ReturnType<typeof routingPlan>; open: (index: number) => void;
}) {
  const b = ed.block, advanced = ngAdvanced.read(b);
  return <>
    <p className="dim">These controls require a compatible grip. A disabled position still reserves its offset. Check the expected button lines and the assigned axes before exporting.</p>
    <div className="cols">
      {ngGripPlan(b, routes).map(({ at, size, name, fields, lines, issues }) => {
        const bytes = b.subarray(at, at + size);
        const edited = bytes.some((v, i) => v !== ed.original[at + i]);
        return <section className="panel" key={name}>
          <div className="spread">
            <h2>{name}</h2>
            <button className="btn compact" disabled={!edited} onClick={() =>
              ed.edit(next => next.set(ed.original.subarray(at, at + size), at))}>
              <RotateCcw/>Reset {name.toLowerCase()}
            </button>
          </div>
          <code>{hex(bytes)}</code>
          <Settings ed={ed} fields={fields}/>
          <Issues list={issues}/>
          <h3>{advanced ? 'Virtual layer' : 'Logical outputs'}</h3>
          <div className="zone-routes">{lines.map(({ label, number, active }) => {
            const valid = number <= 128;
            return <button key={label} className="row" disabled={!active || !valid} onClick={() => open(number - 1)}>
              <b>{label} · Line {number}</b>
              <span>{!active ? 'Off' : !valid ? 'Outside range' : advanced
                ? ngLabel(ngFunction(b, 'layer', number - 1)) : ngLine(b, number - 1).name}</span>
              {active && valid && <ArrowRight size={14}/>}
            </button>;
          })}</div>
        </section>;
      })}
    </div>
  </>;
}
