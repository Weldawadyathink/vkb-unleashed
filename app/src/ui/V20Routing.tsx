import { useMemo } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import type { Editor } from '../App';
import { hex } from '../core/bytes';
import { ngAdvanced, ngLine } from '../core/v20';
import { ngFunction, ngLabel } from '../core/v20Buttons';
import { routingFields, routingPlan, routingTables } from '../core/v20Routing';
import { Sections, Settings } from './Settings';
import { V20Grip } from './V20Grip';
import { Issues, range } from './shared';

export function V20Routing({ ed, selected, choose, open }: {
  ed: Pick<Editor, 'block' | 'original' | 'edit'>; selected: number;
  choose: (selection: number) => void; open: (index: number) => void;
}) {
  const b = ed.block, advanced = ngAdvanced.read(b);
  const plan = useMemo(() => routingPlan(b), [b]);
  const section = Math.floor(selected / 8);
  const tabs = <div className="ng-mode">
    <Sections label="Axis routing" names={[...routingTables, 'Grip']} selected={section}
      select={n => choose(n * 8 + (selected % 8))}/>
  </div>;
  if (section === routingTables.length) return <>{tabs}<V20Grip ed={ed} routes={plan} open={open}/></>;
  const current = plan[selected];
  const { table, index, at, size, mode, name, issues, count, first } = current;
  const edited = (start: number, len: number) => b.subarray(start, start + len).some((v, i) => v !== ed.original[start + i]);
  return <>
    {tabs}
    <div className="cols">
      <section className="panel">
        <div className="spread"><h2>Axis routing</h2><small>{plan.filter(r => r.mode).length} active across all tables</small></div>
        <p className="dim">{table === 'Combine' ? 'Combine two axes in one of eight assignments.' : table === 'Zones'
          ? 'Use travel zones, direction changes or the ends of travel to generate virtual button presses.'
          : 'Use a physical, virtual or logical axis to trigger buttons at specific positions.'}</p>
        <div className="ng-lines" role="group" aria-label={table + ' assignments'}>
          {plan.filter(r => r.table === table).map(r => <button key={r.index} aria-pressed={index === r.index}
            onClick={() => choose(selected - index + r.index)}>
            <b>{r.index + 1}</b><span>{r.name}{edited(r.at, r.size) && ' · Edited'}
              <small>{r.detail}{r.issues.length ? ' · Check settings' : ''}</small></span>
            {r.count > 0 && <code>{r.first}{r.count > 1 ? '–' + (r.first + r.count - 1) : ''}</code>}
          </button>)}
        </div>
      </section>
      <section className="panel" key={selected}>
        <div className="spread"><h2>{table} {index + 1}</h2>
          <button className="btn" disabled={!edited(at, size)} onClick={() =>
            ed.edit(d => d.set(ed.original.subarray(at, at + size), at))}><RotateCcw/>Reset assignment</button>
        </div>
        <code>{hex(b.subarray(at, at + size))}</code>
        <Settings ed={ed} fields={routingFields(b, table, index)}/>
        <Issues list={issues}/>
        {table === 'Thresholds' && <small>Thresholds use tenths of a percent. Verify the resulting button behavior on your controller.</small>}
        {count > 0 && <>
          <h3>Expected outputs</h3>
          {table === 'Zones' && mode === 3 && <div className="zone-preview ng-zone-preview">
            {range(count).map(i => <span key={i}>{first + i}</span>)}
          </div>}
          <p className="dim">{name} · {advanced ? 'Advanced mapping uses the virtual layer.' : 'Advanced mapping is off. Links open logical outputs.'}</p>
          <div className="zone-routes">{range(count).map(i => {
            const line = first + i;
            return <button className="row" key={line} disabled={line > 128} onClick={() => open(line - 1)}>
              <b>Line {line}</b><span>{line > 128 ? 'Outside range' : advanced
                ? ngLabel(ngFunction(b, 'layer', line - 1)) : ngLine(b, line - 1).name}</span>
              <ArrowRight size={14}/>
            </button>;
          })}</div>
        </>}
      </section>
    </div>
  </>;
}
