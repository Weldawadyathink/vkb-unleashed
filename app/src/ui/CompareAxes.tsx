import { useState } from 'react';
import { ArrowRight, Check, ChevronRight } from 'lucide-react';
import type { Hand } from '../core/gladiatorPair';
import type { AxisPair, compareAxes } from '../core/pairedAxes';
import { messageOf, Modal, Notice, Toggle } from './shared';

type Plan = ReturnType<typeof compareAxes>;
type Column = NonNullable<AxisPair['left']>;
const fields: [keyof Column, string][] = [
  ['output', 'Output'], ['source', 'Sensor'], ['inverted', 'Direction'],
  ['low', 'Centre or low'], ['high', 'Ends or high'], ['anti', 'Anti-deadzone'],
  ['curve', 'Active curve'], ['gains', 'Gains'],
];
const hands = ['left', 'right'] as const;

export function CompareAxes({ plan, target, reason, direction, open, stage }: {
  plan: Plan; target: Hand; reason: string; direction: (hand: Hand) => void;
  open: (hand: Hand, index: number) => void;
  stage: (block: Uint8Array, index: number) => boolean;
}) {
  const [only, filter] = useState(false);
  const [selected, choose] = useState(new Set<string>());
  const [preview, review] = useState<Uint8Array>();
  const [error, warn] = useState('');
  const differing = plan.rows.filter(row => row.differs);
  const picked = plan.changes.filter(change => selected.has(change.id));
  function toggle(id: string, on: boolean) {
    const next = new Set(selected);
    if (on) next.add(id); else next.delete(id);
    choose(next);
  }
  function switchTarget(hand: Hand) {
    choose(new Set());
    review(undefined);
    warn('');
    direction(hand);
  }
  function prepare() {
    warn('');
    try { review(plan.apply(selected)); }
    catch (e) { warn(messageOf(e)); }
  }
  return <>
    <div className="compare-toolbar">
      <div className="spread">
        <Toggle label={'Differences only (' + differing.length + ')'} checked={only} set={filter}/>
        {!reason && <label className="ifield"><span>Copy axis settings</span>
          <select value={target} onChange={e => switchTarget(e.target.value as Hand)}>
            <option value="right">Left → Right</option><option value="left">Right → Left</option>
          </select>
        </label>}
        {!reason && <button className="btn primary" disabled={!picked.length}
          onClick={prepare}>Review axis copy ({picked.length})<ArrowRight/></button>}
      </div>
    </div>
    <p className="dim">Direction applies to the output. Check the sensor row for physical inversion. Each stick keeps its calibration, sensors and curve assignments.</p>
    {error && <Notice kind="warn">{error}</Notice>}
    {only && !differing.length && <Notice>All displayed axis settings match.</Notice>}
    {(only ? differing : plan.rows).map(row => {
      const changes = plan.changes.filter(c => c.index === row.index);
      return <section className="paired-axis" key={row.index} aria-label={'Axis ' + (row.index + 1)}>
        <div className="paired-axis-row">
          <h2>Axis {row.index + 1}</h2>
          {hands.map(hand => row[hand] ? <button key={hand} className="link" onClick={() => open(hand, row.index)}
            aria-label={'Edit ' + hand + ' axis ' + (row.index + 1)}>{hand === 'left' ? 'Left' : 'Right'}<ChevronRight size={15}/></button> :
            <small key={hand}>{hand === 'left' ? 'Left' : 'Right'} · Off</small>)}
        </div>
        {fields.map(([key, name]) => {
          const left = row.left?.[key], right = row.right?.[key];
          if ((left ?? '—') === '—' && (right ?? '—') === '—') return null;
          return <div className={'paired-axis-row' + (left !== right ? ' changed' : '')} key={key}>
            <span>{name}</span><span>{left ?? '—'}</span><span>{right ?? '—'}</span>
          </div>;
        })}
        {plan.skipped.get(row.index)?.map(text => <small key={text}>{text}</small>)}
        {!reason && !!changes.length && <div className="row axis-options">
          {changes.map(change => <label key={change.id} className="toggle">
            <input type="checkbox" aria-label={'Copy axis ' + (row.index + 1) + ' ' + change.label + ' to ' + target}
              checked={selected.has(change.id)} onChange={e => toggle(change.id, e.target.checked)}/>
            Copy {change.label.toLowerCase()}
          </label>)}
        </div>}
      </section>;
    })}
    {preview && <Modal title={'Axis changes for the ' + target + ' draft'} onClose={() => review(undefined)}>
      <p>Check each setting before loading it. Opposite directions and different deadzones may be intentional.</p>
      {picked.map(change => <div className="summary-row" key={change.id}>
        <b>Axis {change.index + 1} · {change.label}</b><span>{change.before} → {change.after}</span>
      </div>)}
      <p className="dim">The {target} editor can undo these changes together. Both controllers remain unchanged.</p>
      {reason && <Notice kind="warn">{reason}</Notice>}
      <div className="actions">
        <button className="btn" onClick={() => review(undefined)}>Back</button>
        <button className="btn primary" disabled={!!reason} onClick={() => {
          if (stage(preview, picked[0].index)) return;
          review(undefined); warn('The workspace changed. Reopen the comparison and try again.');
        }}><Check/>Load into {target} editor</button>
      </div>
    </Modal>}
  </>;
}
