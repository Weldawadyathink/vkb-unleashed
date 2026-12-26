import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronRight } from 'lucide-react';
import { LAYERS } from '../core/bindings';
import { firmwareText } from '../core/block';
import type { Hand } from '../core/gladiatorPair';
import { compareAxes } from '../core/pairedAxes';
import { CompareAxes } from './CompareAxes';
import { contactPairs, copyRestriction, differsOn, matchButtons, partner, unavailable,
  type ContactPair, type GripDraft } from '../core/pairedContacts';
import { Brand } from './Home';
import { messageOf, Modal, Notice, Toggle } from './shared';
import type { OpenWorkspace } from './WorkspaceList';
import './compare-contacts.css';

type Pair = Record<Hand, OpenWorkspace>;
type Props = { entries: Pair; close: () => void; open: (entry: OpenWorkspace, line: number, area?: 'buttons' | 'axes') => void };
const hands = ['left', 'right'] as const;
const label = { left: 'Left', right: 'Right' };
const order = ['trigger', 'rapid', 'a2', 'b1', 'd1', 'mini', 'a1', 'a3', 'a4', 'c1', 'thumb', 'f', 'sw1', 'encoder2', 'en'];

function read(entry: OpenWorkspace): GripDraft {
  const { original, productId, layout } = entry.session;
  const { block, controls } = entry.gladiator!.diagram();
  return { block, controls, original, productId, parts: layout?.gladiator };
}

export default function CompareContacts({ entries, close, open }: Props) {
  const [drafts] = useState(() => ({ left: read(entries.left), right: read(entries.right) }));
  const [selected, choose] = useState(new Set<string>());
  const [target, sendTo] = useState<Hand>('right');
  const [layer, show] = useState(0);
  const [axes, showAxes] = useState(false);
  const [only, filter] = useState(false);
  const [preview, review] = useState<ReturnType<typeof matchButtons>>();
  const [error, warn] = useState('');
  const comparison = useMemo(() => {
    try {
      const pairs = contactPairs(drafts).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
      return { pairs };
    } catch (e) { return { pairs: [], error: messageOf(e) }; }
  }, [drafts]);
  const { pairs } = comparison;
  const plan = useMemo(() => compareAxes(drafts, target), [drafts, target]);
  const differentAxes = plan.rows.filter(row => row.differs).length;
  function direction(hand: Hand) { sendTo(hand); choose(new Set()); warn(''); }
  const different = pairs.filter(r => differsOn(r, layer));
  const from = partner(target);
  const stop = () => {
    for (const hand of hands) {
      const e = entries[hand], saved = drafts[hand], current = read(e);
      if (current.block !== saved.block || current.original !== saved.original || current.controls !== saved.controls || current.parts !== saved.parts)
        return 'A draft or layout changed. Reopen the comparison to use the current controls.';
      if (e.gone || e.busy || e.session.unverifiedRead) return 'Check both workspaces before copying settings.';
    }
    return axes ? plan.restriction : copyRestriction(drafts, target);
  };
  const reason = comparison.error || stop();
  function toggle(id: string, add: boolean) {
    const next = new Set(selected);
    if (add) next.add(id); else next.delete(id);
    choose(next);
  }
  function prepare() {
    warn('');
    try {
      const reason = stop();
      if (reason) throw new Error(reason);
      review(matchButtons(drafts, target, selected));
    } catch (e) { warn(messageOf(e)); }
  }
  function stage() {
    if (!preview) return;
    const entry = entries[target], reason = stop();
    if (reason || !entry.gladiator!.stage(drafts[target].block, preview.updated)) {
      review(undefined);
      warn(reason || 'The draft could not be changed. Reopen the comparison and try again.');
      return;
    }
    open(entry, preview.changes[0].line);
  }
  function side(pair: ContactPair, hand: Hand) {
    const item = pair[hand], entry = entries[hand];
    return item ? <button key={hand} className="contact-output" disabled={entry.busy}
      aria-label={'Edit ' + hand + ' line ' + item.line + ' ' + item.name}
      onClick={() => open(entry, item.line)}>
      <span><small>{label[hand]} · {item.line} · {item.name}</small>{item.outputs[layer]}</span><ChevronRight size={15}/>
    </button> : <span key={hand} className="no-contact">{label[hand]} · No match</span>;
  }
  return <main className="contact-compare">
    <div className="spread"><Brand/>
      <button className="btn" onClick={close}><ArrowLeft/>Dual Gladiators</button>
    </div>
    <h1>Compare controls</h1>
    <p className="dim">Comparing both drafts. {axes ? 'Outputs are paired by logical axis number. Choose an output to open its axis editor.' :
      'Select a line to open its editor. Missing or ambiguous contacts stay separate.'}</p>
    <div className="compare-hands">{hands.map(hand => <div key={hand}>
      <b>{label[hand]} · #{entries[hand].id}</b> · {entries[hand].session.name}
      <small>Firmware {firmwareText(drafts[hand].block)}{entries[hand].profileChanged && ' · Draft edits'}</small>
    </div>)}</div>
    {!!plan.rows.length && <div className="seg compare-view">
      <button className={!axes ? 'on' : ''} aria-pressed={!axes} onClick={() => showAxes(false)}>Buttons and hats</button>
      <button className={axes ? 'on' : ''} aria-pressed={axes} onClick={() => showAxes(true)}>
        Axes · {differentAxes} different</button>
    </div>}
    {reason && <Notice kind="warn">{reason}</Notice>}
    {error && !axes && <Notice kind="warn">{error}</Notice>}
    {axes ? <CompareAxes plan={plan} target={target} direction={direction} reason={reason}
      open={(hand, index) => open(entries[hand], index + 1, 'axes')}
      stage={(next, index) => {
        const entry = entries[target];
        if (comparison.error || stop() || !entry.gladiator!.stage(drafts[target].block, next)) return false;
        open(entry, index + 1, 'axes');
        return true;
      }}/> : pairs.length > 0 && <>
      <div className="compare-toolbar">
        <div className="spread">
          <div className="seg">{LAYERS.map((name, i) => <button key={i} className={layer === i ? 'on' : ''} aria-pressed={layer === i}
            onClick={() => show(i)}>{name}</button>)}</div>
          <Toggle label={'Differences only (' + different.length + ')'} checked={only} set={filter}/>
        </div>
        {!reason && !layer && <div className="spread">
          <label className="ifield"><span>Copy buttons</span>
            <select value={target} onChange={e => direction(e.target.value as Hand)}>
              <option value="right">Left → Right</option><option value="left">Right → Left</option>
            </select>
          </label>
          <button className="btn primary" disabled={!selected.size} onClick={prepare}>Review copy ({selected.size})<ArrowRight/></button>
        </div>}
      </div>
      <p className="dim">{layer ? 'Shift layers are for comparison. Choose Normal to copy button numbers.' :
        'Only plain joystick buttons can be copied. A shared line, encoder, macro or other special assignment needs individual review.'}</p>
      {only && !different.length && <Notice>All displayed outputs match on this layer.</Notice>}
      {(only ? different : pairs).map(pair => {
        const differs = differsOn(pair, layer);
        const why = !layer && differs && !reason ? unavailable(pair, drafts, target) : '';
        return <div className={'compare-contact' + (differs ? ' differs' : '')} key={pair.id}>
          <div><b>{pair.title}</b><small>{pair.label}{differs && ' · Different'}</small></div>
          {hands.map(hand => side(pair, hand))}
          {!reason && !layer && differs && (why ? <small className="contact-note">{why}</small> :
            <label className="toggle"><input type="checkbox" checked={selected.has(pair.id)}
              aria-label={'Copy ' + pair.title + ' ' + pair.label + ' to ' + target}
              onChange={e => toggle(pair.id, e.target.checked)}/>Copy</label>)}
        </div>;
      })}
    </>}
    {preview && <Modal title={'Copy to ' + target + ' draft'} onClose={() => review(undefined)}>
      <p>{label[from]} #{entries[from].id} → {label[target]} #{entries[target].id}. Only the listed button numbers will change.
        Shift layers that use the same output will follow it.</p>
      {preview.changes.map(c => <div className="summary-row" key={c.line}><b>{c.line} · {c.name}</b>
        <span>Button {c.before} → {c.after}</span></div>)}
      {preview.duplicates.map(([n, lines]) => <Notice kind="warn" key={n}>Button {n} appears on lines {lines.join(', ')} in this draft. Check for shared game actions.</Notice>)}
      <p className="dim">Calibration, grip records, Shift destinations, game notes and macros stay with each stick. Undo in the {target} editor to reverse this step. Writing to USB requires a separate review.</p>
      {reason && <Notice kind="warn">{reason}</Notice>}
      <div className="actions">
        <button className="btn" onClick={() => review(undefined)}>Back</button>
        <button className="btn primary" disabled={!!reason} onClick={stage}><Check/>Load into {target} editor</button>
      </div>
    </Modal>}
  </main>;
}
