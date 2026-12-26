import { useMemo, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { Editor } from '../App';
import { hasButtonExtension } from '../core/block';
import { encoderMultipliers } from '../core/encoder';
import { multiplierUses, setMultiplierTable } from '../core/encoderTable';
import { Modal, Notice } from './shared';

const contents = (b: Uint8Array) => encoderMultipliers.map(f => f.read(b));

export function EncoderTable({ ed, line }: { ed: Editor; line?: number }) {
  const [opened, show] = useState(false);
  if (!hasButtonExtension(ed.block)) return null;
  return <>
    <button className="btn encoder-settings" onClick={() => show(true)}>
      <SlidersHorizontal/>Encoder multipliers
    </button>
    {opened && <Table ed={ed} line={line} close={() => show(false)}/>}
  </>;
}

function Table({ ed, line, close }: { ed: Editor; line?: number; close: () => void }) {
  const users = useMemo(() => multiplierUses(ed.block), [ed.block]);
  const current = contents(ed.block), original = contents(ed.original);
  const [draft, set] = useState(() => current.map(n => n ? String(n) : ''));
  const values = draft.map(Number);
  const invalid = draft.map((s, i) => !s ? !!(current[i] && original[i]) :
    !/^\d+$/.test(s) || values[i] < 1 || values[i] > 4095);
  const changed = values.some((n, i) => n !== current[i]);
  const missing = users.flatMap((list, i) => list.length && !values[i] ? [i + 1] : []);
  return <Modal title="Encoder multipliers" onClose={close}>
    <p>Every encoder in this profile shares these eight slots. Enter a factor from 1 to 4095. Review the listed lines before applying changes.</p>
    <div className="setting-fields encoder-rates">
      {encoderMultipliers.map((field, i) => <label key={i} className={'field' + (values[i] !== current[i] ? ' changed' : '')}>
        <span>{field.label}
          {users[i].map(name => <small key={name} className={name.startsWith('Line ' + line + ' ·') ? 'here' : ''}>{name}</small>)}
          {!users[i].length && <small>Unused</small>}
        </span>
        <input type="text" inputMode="numeric" autoComplete="off" aria-label={field.label} placeholder="Unset"
          aria-invalid={invalid[i]} value={draft[i]} onChange={e => set(draft.map((v, n) => n === i ? e.target.value : v))}/>
      </label>)}
    </div>
    {invalid.some(Boolean) ? <Notice kind="warn">Use whole numbers from 1 to 4095. Restore the original values to clear a slot that was unset.</Notice> :
      !!missing.length && <Notice kind="warn">In use with no value · {missing.join(', ')}. Enter a multiplier for each active slot.</Notice>}
    <p className="dim">For a partial write, the table is in Common settings and hats. Its slot assignments are in Buttons and logic.</p>
    <div className="actions">
      <button className="btn ghost" onClick={() => set(original.map(n => n ? String(n) : ''))}>Restore original values</button>
      <button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!changed || invalid.some(Boolean)} onClick={() => {
        ed.edit(b => setMultiplierTable(b, ed.original, values), 'static');
        close();
      }}>Apply to draft</button>
    </div>
  </Modal>;
}
