import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp, Keyboard, Plus, Square, Trash2 } from 'lucide-react';
import { composeShortcuts, countSteps, emptyRange, impact, macroUsage, roundPause, type Stroke } from '../core/macroBuilder';
import { macroOptions, POINTS, sameBank, TIME_SETS, timing } from '../core/macros';
import { extendedKeys, heldModifiers, keyboardChoices, keyName, modifierIndex, MODS, usageForKey } from '../core/outputs';
import { Issues, messageOf, Modal, Notice, NumberField, Numeric, range, Toggle } from './shared';
import type { MacroDraft } from './useMacroDraft';

const label = (s: Stroke) => [...MODS.filter((_, i) => s.modifiers & (1 << i)), keyName(s.usage)].join(' + ');

export function MacroBuilder({ bank, profile, done, close }: {
  bank: MacroDraft; profile?: Uint8Array; done: (first: number, count: number) => void; close: () => void;
}) {
  const usage = useMemo(() => macroUsage(bank.block, profile), [bank.block, profile]);
  const [first, begin] = useState(Math.min(bank.row, usage.length - 1));
  const [set, choose] = useState(macroOptions(bank.block, first).set);
  const [strokes, change] = useState<Stroke[]>([]);
  const [measure, recordGaps] = useState(false), [collecting, capture] = useState(false);
  const [checked, confirm] = useState(false), [message, warn] = useState('');
  const held = useRef(0), previous = useRef<number>(), recordedSteps = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const extended = !profile || extendedKeys(profile);
  const { press, release } = timing(bank.block, set, bank.legacy);
  const steps = countSteps(strokes), rows = Math.ceil(steps / POINTS);
  const free = emptyRange(usage, Math.max(1, rows));
  const warnings = impact(usage, first, rows);
  const draft = useMemo(() => {
    if (!strokes.length) return {};
    try { return { next: composeShortcuts(bank.block, profile, first, set, strokes, bank.legacy) }; }
    catch (e) { return { error: messageOf(e) }; }
  }, [bank.block, profile, first, set, strokes, bank.legacy]);
  const ready = draft.next && !sameBank(draft.next.block, bank.block);

  useEffect(() => { confirm(false); }, [first, set, strokes, usage]);
  useEffect(() => {
    if (!collecting) return;
    const stop = () => capture(false);
    window.addEventListener('blur', stop);
    return () => window.removeEventListener('blur', stop);
  }, [collecting]);
  useEffect(() => {
    const el = list.current;
    if (el && collecting) el.scrollTop = el.scrollHeight;
  }, [strokes.length, collecting]);

  function append(usageCode: number, bits: number, time?: number) {
    if (usageCode > 103 && !extended) { warn('Enable extended keys in Device settings for F13–F24.'); return; }
    const elapsed = measure && time !== undefined && previous.current !== undefined
      ? Math.max(0, time - previous.current - press - release) : 0;
    const pause = roundPause(elapsed);
    const nextCount = (time === undefined ? steps : recordedSteps.current) + (pause ? 2 : 1);
    if (nextCount > usage.length * POINTS) {
      capture(false); warn('The sequence is full. Remove steps to continue.'); return;
    }
    previous.current = time;
    recordedSteps.current = nextCount;
    if (elapsed > 12500) warn('A long pause was shortened to 12,500 ms. Review the timing below.');
    change(old => {
      const result = old.slice();
      if (pause && result.length) result[result.length - 1] = { ...result[result.length - 1], pause };
      result.push({ usage: usageCode, modifiers: bits, pause: 0 });
      return result;
    });
  }

  // Only this explicitly armed button consumes keys. Tab always leaves it.
  function key(e: KeyboardEvent<HTMLButtonElement>) {
    if (!collecting || e.code === 'Tab') return;
    e.preventDefault(); e.stopPropagation();
    if (e.code === 'Escape') { capture(false); return; }
    const i = modifierIndex(e.code);
    if (i !== -1) {
      if (e.type === 'keydown') held.current |= 1 << i;
      else held.current &= ~(1 << i);
      return;
    }
    if (e.repeat || e.type !== 'keydown') return;
    const code = usageForKey(e.code);
    if (!code || e.nativeEvent.isComposing) { warn('Unrecognized key. Use the manual picker.'); return; }
    append(code, heldModifiers(held.current, e), e.nativeEvent.timeStamp);
  }

  function move(i: number, j: number) {
    const next = strokes.slice();
    [next[i], next[j]] = [next[j], next[i]];
    change(next);
  }

  return <Modal wide title="Build a keyboard sequence" onClose={close}>
    {!strokes.length && <p>Capture shortcuts in order or add a key manually. Each row holds four steps. The builder links rows and adds the result to your draft in one undo step.</p>}
    <div className="build-destination">
      <NumberField label="Start at macro" value={first + 1} min={1} max={usage.length} set={n => begin(n - 1)}/>
      <label className="field"><span>Timing set</span>
        <select value={set} onChange={e => choose(+e.target.value)}>
          {range(TIME_SETS).map(i => {
            const t = timing(bank.block, i, bank.legacy);
            return <option key={i} value={i}>{i + 1} · {t.press} / {t.release} ms</option>;
          })}
        </select>
      </label>
    </div>
    <div className="row">
      <button className={'btn ' + (collecting ? 'risky' : 'primary')} onKeyDown={key} onKeyUp={key}
        onBlur={() => capture(false)} onClick={e => {
          e.currentTarget.focus();
          previous.current = undefined; held.current = 0; recordedSteps.current = steps; warn(''); capture(!collecting);
        }}>{collecting ? <><Square/>Stop capture</> : <><Keyboard/>Capture sequence</>}</button>
      <Toggle label="Include pauses between shortcuts" checked={measure} set={recordGaps}/>
    </div>
    {collecting && <Notice>Press shortcuts here. Escape or leaving the button stops capture. Use the manual picker for Tab, Escape and reserved shortcuts.</Notice>}
    {message && <Notice kind="warn">{message} <button className="link" onClick={() => warn('')}>Dismiss</button></Notice>}
    <Manual extended={extended} add={append}/>
    {strokes.length > 0 && <>
      <div ref={list} className="build-strokes" role="list" aria-label="Sequence steps">
        {strokes.map((s, i) => <div role="listitem" key={i}>
          <span><small>{i + 1}</small> {label(s)}</span>
          <label className="row">Pause
            <Numeric label={'Pause after shortcut ' + (i + 1)} value={s.pause} min={0} max={12500} step={10}
              set={n => change(old => old.map((stroke, j) => i === j ? { ...stroke, pause: roundPause(n) } : stroke))}/> ms
          </label>
          <div className="row">
            <button className="icon-btn" aria-label={'Move shortcut ' + (i + 1) + ' up'} disabled={!i} onClick={() => move(i, i - 1)}><ArrowUp/></button>
            <button className="icon-btn" aria-label={'Move shortcut ' + (i + 1) + ' down'} disabled={i === strokes.length - 1} onClick={() => move(i, i + 1)}><ArrowDown/></button>
            <button className="icon-btn" aria-label={'Remove shortcut ' + (i + 1)}
              onClick={() => change(strokes.filter((_, n) => n !== i))}><Trash2/></button>
          </div>
        </div>)}
      </div>
      <small>Each pause adds a delay step after the normal {press + release} ms cycle. Pauses round to 10 ms up to 1,250 ms and to 100 ms above that.</small>
      <div className="spread">
        <b>{steps} {steps === 1 ? 'step' : 'steps'} · {rows === 1 ? 'Macro ' + (first + 1) : 'Macros ' + (first + 1) + '–' + (first + rows)}
          {draft.next && ' · ' + draft.next.duration + ' ms'}</b>
        {free !== first && free >= 0 && <button className="link" onClick={() => begin(free)}>Use free range at {free + 1}</button>}
      </div>
      {draft.error && <Notice kind="warn">{draft.error}</Notice>}
      {profile && (profile[0xb] & 12) !== 12 && <Notice>Keyboard shortcuts require logical mapping and a virtual keyboard in the profile.</Notice>}
      {draft.next && !ready && <Notice>This sequence already matches the draft.</Notice>}
      {ready && warnings.length > 0 && <div className="build-warning">
        <Issues list={warnings}/>
        <Toggle label="Replace the listed rows and update their existing uses" checked={checked} set={confirm}/>
      </div>}
    </>}
    <div className="actions build-actions">
      <button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!ready || !!(warnings.length && !checked)}
        onClick={() => {
          const plan = draft.next;
          if (plan) bank.edit(b => b.set(plan.block), 'static', undefined, () => done(first, plan.count));
        }}>Add to draft</button>
    </div>
  </Modal>;
}

function Manual({ extended, add }: { extended: boolean; add: (usage: number, bits: number) => void }) {
  const [code, pick] = useState(4), [bits, set] = useState(0);
  return <details className="build-manual">
    <summary>Add a key manually</summary>
    <div className="row">
      <select value={code} aria-label="Manual key" onChange={e => pick(+e.target.value)}>
        {Object.entries(keyboardChoices(extended)).map(([id, text]) => <option key={id} value={id}>{text}</option>)}
      </select>
      <button className="btn" onClick={() => add(code, bits)}><Plus/>Add shortcut</button>
    </div>
    <div>{MODS.map((m, i) => <Toggle key={m} checked={!!(bits & (1 << i))} set={() => set(bits ^ (1 << i))} label={m}/>)}</div>
  </details>;
}
