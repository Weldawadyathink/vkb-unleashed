import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { Editor } from '../App';
import { editLines, layerNames, logicalOnly, numberOutputs, operations, relocates, type Layer, type Operation } from '../core/buttonGroup';
import type { LiveState } from '../core/input';
import { lineChanged, owners } from '../core/physical';
import { LINES, physicalFunction } from '../core/schema';
import { Diff } from './Diff';
import { Sections } from './Settings';
import { messageOf, Modal, Notice, NumberField, range } from './shared';

export function ButtonGroup({ ed, live, line, close, select }: {
  ed: Editor; live: LiveState | null; line: number; close: () => void; select: (n: number) => void;
}) {
  const [op, action] = useState<Operation>('number');
  const [chosen, layerChoice] = useState<Layer>('logical');
  const [first, start] = useState(line), [last, end] = useState(line);
  const [target, dest] = useState((line + 1) % LINES);
  const [button, number] = useState(1);
  const [press, mode] = useState(false);
  const [lines, setLines] = useState<number[]>([]);
  const [listening, listen] = useState(false);
  const [info, note] = useState('');
  const { block, original, controls } = ed;
  const owner = useMemo(() => owners(block), [block]);
  const layer = press || logicalOnly(op) ? 'logical' : chosen;
  const move = relocates(op), numbering = press || op === 'number';
  const marker = useRef(0);
  const toggle = (enabled: boolean) => {
    marker.current = live?.monitor.recent(1)[0]?.n ?? 0;
    note(''); listen(enabled);
  };

  useEffect(() => {
    if (!listening) return;
    if (!live?.tail) { listen(false); note('Physical input is unavailable.'); return; }
    const latest = live.monitor.lastPress;
    if (!latest || latest.n <= marker.current) return;
    // Multiple edges can arrive between animation frames. Start after the snapshot that armed listening.
    const events = live.monitor.recent().reverse();
    if (events.length && events[0].n > marker.current + 1) {
      listen(false); note('Some events were missed. Check the order before continuing.'); return;
    }
    const additions: number[] = [];
    for (const e of events) {
      if (e.n <= marker.current || e.type !== 'physical' || !e.value) continue;
      const i = e.control - 1;
      if (owner[i] !== i || !physicalFunction(block, i).plain) {
        note('Skipped line ' + e.control + '. It uses a special physical function.'); continue;
      }
      if (!lines.includes(i) && !additions.includes(i)) additions.push(i);
    }
    marker.current = events.at(-1)?.n ?? marker.current;
    if (additions.length) setLines(old => [...old, ...additions]);
  }, [live, listening, owner, block, lines]);

  const preview = useMemo(() => {
    if (press && !lines.length) return {};
    try {
      const next = press ? numberOutputs(block, lines, button)
        : editLines(block, original, { op, layer, first, last, target, button });
      const changed = range(LINES).filter(i => lineChanged(next, block, i));
      if (!changed.length) return { error: 'The selected assignments already match.' };
      return { next, changed, diff: <Diff before={block} after={next}/> };
    } catch (err) { return { error: messageOf(err) }; }
  }, [press, lines, block, original, op, layer, first, last, target, button]);
  const apply = () => {
    const { next, changed } = preview;
    if (!next || !changed || listening) return;
    const focus = press ? lines[0] : move ? target : first;
    close();
    ed.edit(b => b.set(next), layer === 'logical' && (numbering || op === 'auto' || op === 'disable') ? 'verified' : 'static',
      undefined, () => select(focus));
  };
  const highest = button + (press ? lines.length - 1 : last - first);
  return <Modal wide title="Edit button lines" onClose={close}>
    {live && <Sections names={['Line range', 'Press in order']} label="Choose lines" selected={+press}
      select={n => { toggle(false); mode(!!n); }}/>}
    {press ? <>
      <p>Press normal buttons in order. Each contact is counted once. This changes its logical output, leaving physical functions and Shift routes in place.</p>
      {!live?.tail && <Notice>This controller needs to report physical contacts to record a sequence.</Notice>}
      <div className="row">
        <button className={'btn ' + (listening ? 'primary' : '')} disabled={!live?.tail && !listening}
          onClick={() => toggle(!listening)}>{listening ? 'Stop listening' : 'Listen for presses'}</button>
        <button className="btn" disabled={!lines.length} onClick={() => { setLines([]); note(''); }}>Clear order</button>
        <small>{lines.length} selected</small>
      </div>
      {!!lines.length && <div className="row">{lines.map((i, index) => <button key={i} className="btn" aria-label={'Remove line ' + (i + 1)}
        onClick={() => setLines(old => old.filter(n => n !== i))}>{controls.get(i + 1)?.name || 'Line ' + (i + 1)} → {index + button}<X size={13}/></button>)}</div>}
      {info && <Notice>{info}</Notice>}
    </> : <>
      <div className="settings-grid">
        <label className="field">Operation<select value={op} onChange={e => action(e.target.value as Operation)}>
          {Object.entries(operations).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select></label>
        <label className="field">Layer<select value={layer} disabled={logicalOnly(op)} onChange={e => layerChoice(e.target.value as Layer)}>
          {Object.entries(layerNames).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select></label>
        <NumberField label="First line" value={first + 1} min={1} max={128} set={n => { start(n - 1); end(v => Math.max(v, n - 1)); }}/>
        <NumberField label="Last line" value={last + 1} min={1} max={128} set={n => end(n - 1)}/>
        {(move || op === 'fill') && <NumberField label={move ? 'Destination line' : 'Copy output from line'}
          value={target + 1} min={1} max={128} set={n => dest(n - 1)}/>}
      </div>
      {move && <p className="dim">Replaces lines {target + 1}–{target + last - first + 1}. {op === 'move' && 'The vacated lines are disabled. '}
        Auto and ordinary buttons with no Shift override follow the new line. Explicit links, including Shift targets, keep their numbers.</p>}
      {op === 'restore' && <p className="dim">Restore only the selected layer from the last device read or opened profile.</p>}
    </>}
    {numbering && <NumberField label="First joystick button" min={1} max={128} value={button} set={number}/>}
    {preview.next && numbering && highest > block[0x1d] &&
      <Notice kind="warn">Some numbers exceed the {block[0x1d]} logical buttons reported by this profile. Check Device settings.</Notice>}
    {preview.error && <Notice kind="warn">{preview.error}</Notice>}
    {preview.changed && <h3>Preview · {preview.changed.length} {preview.changed.length === 1 ? 'line' : 'lines'} changed</h3>}
    {preview.diff}
    <div className="actions">
      <button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!preview.next || listening} onClick={apply}><Check/>Apply to draft</button>
    </div>
  </Modal>;
}
