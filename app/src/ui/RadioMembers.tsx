import { useMemo } from 'react';
import type { Editor } from '../App';
import { chooseRadioMaster, radioWarnings, type RadioTable } from '../core/buttonGroups';
import { Notice } from './shared';

export function RadioMembers({ ed, index, select, table }: {
  ed: Pick<Editor, 'block' | 'edit'>; index: number; select: (i: number) => void; table: RadioTable;
}) {
  const contacts = useMemo(() => table(ed.block), [ed.block, table]);
  const current = contacts.find(c => c.index === index);
  if (!current) return null;
  const others = contacts.filter(c => c.group === current.group && c.index !== index);
  const [warning] = radioWarnings(contacts.filter(c => c.group === current.group));
  const old = others.filter(c => c.master).map(c => c.index + 1);
  return <div className="radio-members" role="group" aria-label={'Radio group ' + current.group + ' members'}>
    {warning && <Notice kind="warn">{warning}</Notice>}
    {others.length ? <>
      <p className="dim">Other contacts in group {current.group}</p>
      <div className="row">{others.map(c => <button key={c.index} className="btn" onClick={() => select(c.index)}>
        Line {c.index + 1}{c.master && ' · Startup'}{c.alternate && ' · Alternate'}
      </button>)}</div>
      {(!current.master || old.length > 0) && <>
        {old.length > 0 && <p className="dim">Selecting this contact clears the startup flag on {old.length === 1 ? 'line' : 'lines'} {old.join(', ')}.</p>}
        <button className="btn" onClick={() => ed.edit(b => chooseRadioMaster(b, table, index, current.group), 'static')}>
          Use line {index + 1} at startup
        </button>
      </>}
    </> : <p className="dim">Choose group {current.group} on another physical contact to add a second position.</p>}
  </div>;
}
