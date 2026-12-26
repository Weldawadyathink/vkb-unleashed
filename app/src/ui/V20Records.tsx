import { useState } from 'react';
import type { Editor } from '../App';
import { hex } from '../core/bytes';
import { buttonRecord, ngFunction, ngLabel, type NgTable } from '../core/v20Buttons';
import { Modal } from './shared';

type Action = { name: string; apply: (b: Uint8Array) => void };

export function V20Records({ ed, records, caption, primary, reset, confirm }: {
  ed: Pick<Editor, 'block' | 'edit'>; records: [NgTable, number][]; caption: string;
  primary: Action; reset?: Action; confirm: string;
}) {
  const [choice, choose] = useState<'primary' | 'reset'>();
  const action = choice === 'primary' ? primary : choice === 'reset' ? reset : undefined;
  const preview = action ? ed.block.slice() : undefined;
  if (preview) action!.apply(preview);
  return <>
    <div className="row">
      <button className="btn" onClick={() => choose('primary')}>{primary.name}</button>
      {reset && <button className="btn" onClick={() => choose('reset')}>{reset.name}</button>}
    </div>
    {action && preview && <Modal title={action.name} onClose={() => choose(undefined)}>
      <p>{caption}</p>
      {records.map(([table, i]) => {
        const at = buttonRecord(table, i);
        return <div className="ng-route" key={table + i}>
          <h3>{table === 'contact' ? 'Contact' : 'Virtual line'} {i + 1}</h3>
          {[ed.block, preview].map((d, j) => <div className="spread" key={j}>
            <span>{j ? 'After' : 'Before'} · {ngLabel(ngFunction(d, table, i))}</span>
            <code>{hex(d.subarray(at, at + 3))}</code>
          </div>)}
        </div>;
      })}
      <div className="actions">
        <button className="btn" onClick={() => choose(undefined)}>Cancel</button>
        <button className="btn primary" onClick={() => { ed.edit(action.apply); choose(undefined); }}>{confirm}</button>
      </div>
    </Modal>}
  </>;
}
