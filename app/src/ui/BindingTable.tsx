import { memo } from 'react';
import { ACTION_LIMIT, LAYERS, type Binding, type BindingRow, type Route, type Sheet } from '../core/bindings';

interface CellProps {
  route: Route;
  value?: Binding;
  edit: (r: Route, action: string, accept?: boolean) => void;
  advance: (r: Route) => void;
}

const BindingCell = memo(function BindingCell({ route, value, edit, advance }: CellProps) {
  const changed = value && (route.missing || value.control !== route.control || value.output !== route.output);
  const name = route.key.startsWith('b') ? 'Line ' + route.key.slice(1, -2) + ' ' + LAYERS[route.layer] : 'Axis ' + route.key.slice(1);
  return <td className={changed ? 'check-route' : undefined}>
    <div className="binding-value">
      <span className="route-output">{route.output}</span>
      <input type="text" data-key={route.key} aria-label={name + ' action'} value={value?.action ?? ''} placeholder="Game action"
        autoComplete="off" maxLength={ACTION_LIMIT} onChange={e => edit(route, e.target.value)}
        onKeyDown={e => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault(); advance(route);
        }}/>
      <b className="printed-action">{value?.action}</b>
      {changed && <div className="route-alert">
        <span>Check · Previously {value.control} → {value.output}</span>
        {!route.missing && <button className="link" onClick={() => edit(route, value.action, true)}>Accept current output</button>}
        <button className="link" onClick={() => edit(route, '')}>Remove action</button>
      </div>}
    </div>
  </td>;
});

export function BindingTable({ rows, sheet, shifts, edit, advance, jump }: {
  rows: BindingRow[]; sheet: Sheet; shifts: boolean; jump: (row: BindingRow) => void;
} & Pick<CellProps, 'edit' | 'advance'>) {
  return <div className="binding-tables">
    {(['Line', 'Axis'] as const).map(kind => {
      const filtered = rows.filter(r => r.kind === kind);
      if (!filtered.length) return null;
      const heading = kind === 'Axis' ? 'Axes' : 'Buttons';
      const layers = kind === 'Axis' || !shifts ? 1 : 3;
      return <section key={kind}>
        <h3>{heading} <span className="pill">{filtered.length}</span></h3>
        <table aria-label={heading + ' and actions'} className={'sheet-table layers-' + layers}>
          <thead><tr><th>Control</th>{LAYERS.slice(0, layers).map(layer =>
            <th key={layer}>{kind === 'Axis' ? 'Axis output' : layer} · game action</th>)}</tr></thead>
          <tbody>{filtered.map(row => <tr key={row.number}>
            <th scope="row">
              <button className="line-name" disabled={row.routes[0].missing} onClick={() => jump(row)}
                aria-label={'Edit ' + row.kind.toLowerCase() + ' ' + row.number}>
                <span className="route-number">{kind === 'Axis' ? 'A' : ''}{row.number}</span>
                <span>{row.control}{row.source && <small>{row.source}</small>}</span></button>
            </th>
            {row.routes.slice(0, layers).map(r =>
              <BindingCell key={r.key} route={r} value={sheet.actions[r.key]} edit={edit} advance={advance}/>)}
          </tr>)}</tbody>
        </table>
      </section>;
    })}
  </div>;
}
