import { useState } from 'react';
import type { FieldDifference } from '../core/fieldDifferences';

const pageSize = 40;
export function ChangedSettings({ rows }: { rows: (FieldDifference & { area: string })[] }) {
  const [query, search] = useState('');
  const [count, setCount] = useState(pageSize);
  const searchable = rows.length > 10;
  const needle = searchable ? query.trim().toLowerCase() : '';
  const selected = needle ? rows.filter(r => [r.area, r.label, r.from, r.to].join(' ').toLowerCase().includes(needle)) : rows;
  return <div className="named-changes">
    {searchable && <div className="spread">
      <input type="search" className="search" aria-label="Filter changed settings" placeholder="Filter changed settings" value={query}
        onChange={e => { search(e.target.value); setCount(pageSize); }}/>
      <small>{selected.length} of {rows.length} settings</small>
    </div>}
    {!selected.length ? <p className="dim">No matching settings.</p> :
      <table className="lines" aria-label="Changed settings">
        <thead><tr><th>Setting</th><th>Before</th><th>After</th></tr></thead>
        <tbody>{selected.slice(0, count).map(({ area, label, from, to }, i) => <tr key={i}>
          <td><small>{area}</small>{label}</td><td>{from}</td><td>{to}</td>
        </tr>)}</tbody>
      </table>}
    {selected.length > count && <button className="link" onClick={() => setCount(count + pageSize)}>
      Show {Math.min(pageSize, selected.length - count)} more settings</button>}
  </div>;
}
