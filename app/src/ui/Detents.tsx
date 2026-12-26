import { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowRight, Check, Copy, Crosshair, Plus, Trash2 } from 'lucide-react';
import type { Editor } from '../App';
import {
  activeSet, clearDetent, copySet, detentAddresses, detentControls, detentLayout, detentPool, detentWarnings,
  ENABLED, eventLines, extended, makeActive, measureDetent, NEW_DETENTS, readDetent, resizeSet,
  setType, tecsControls, throttleFamily, throttleTenths, typeLabels, type Throttle,
} from '../core/detents';
import { renameTecs, tecsName } from '../core/detentBank';
import { u16 } from '../core/input';
import { MockStick } from '../core/mock';
import { outputName } from '../core/outputs';
import type { Session } from '../session';
import { Issues, messageOf, Modal, Notice, range, SelectField, Toggle } from './shared';
import { DetentClipboard } from './DetentClipboard';
import { DetentTrack } from './DetentTrack';
import { SettingGroup, SettingRow } from './Settings';

const BankTransfer = lazy(() => import('./DetentDatabase').then(m => ({ default: m.BankTransfer })));

function sensorName(n: number) { return n === 0 ? 'Left' : 'Right'; }
type Sample = [number, number];

/** Watch the two raw lever words only. A stale sample must never be offered for capture. */
function useLevers(session: Session) {
  const t = session.transport;
  const [raw, display] = useState<Sample>();
  useEffect(() => {
    display(undefined);
    if (!t?.onInput) return;
    let a = 0, b = 0, seen = -Infinity;
    const off = t.onInput((id, bytes) => {
      if (id !== 8 || bytes[0] !== 0x37 || bytes.length < 17) return;
      a = u16(bytes, 1) << 16 >> 16; b = u16(bytes, 3) << 16 >> 16;
      seen = performance.now();
    });
    let last: Sample | undefined;
    const timer = setInterval(() => {
      if (performance.now() - seen > 900) {
        if (last) { last = undefined; display(undefined); }
      } else if (!last || last[0] !== a || last[1] !== b) {
        last = [a, b]; display(last);
      }
    }, 40);
    return () => { off(); clearInterval(timer); };
  }, [t]);
  return raw;
}

function LeverView({ session, ed, family, rows, index, select }: {
  session: Session; ed: Editor; family: Throttle; rows: number[]; index: number; select: (n: number) => void;
}) {
  const raw = useLevers(session);
  const [grip, choose] = useState(0);
  const [first, capture] = useState<number>();
  const [result, measure] = useState<ReturnType<typeof measureDetent>>();
  const [error, warn] = useState('');
  const demo = session.transport instanceof MockStick ? session.transport : undefined;
  const at = rows[index];
  const enabled = at !== undefined && !!(ed.block[at] & 7);
  const clear = () => { capture(undefined); measure(undefined); warn(''); };
  const current = raw?.[grip];
  return <section className="panel lever-view">
    <div className="spread"><h3>Lever travel</h3>
      {raw ? <div className="row">{raw.map((v, i) => <span className="pill" key={i}>{sensorName(i)} · {(throttleTenths(v) / 10).toFixed(1)}%</span>)}</div> :
        <small>{session.transport ? 'Waiting for sensor report 08 / 37' : 'Offline profile'}</small>}
    </div>
    <DetentTrack family={family} index={index} select={select} raw={raw}
      rows={rows.map(at => readDetent(ed.block, at, family))}/>
    {session.transport && enabled && <div className="detent-capture">
      <div className="spread">
        <label className="row">Measure with <select value={grip} onChange={e => { choose(+e.target.value); clear(); }}>
          <option value={0}>Left lever</option><option value={1}>Right lever</option>
        </select></label>
        {demo && <label className="row">Simulate<input type="range" min={0} max={1000}
          aria-label="Simulated lever position" key={grip} defaultValue={Math.round(demo.axes[grip] * 1000)}
          onChange={e => { demo.axes[grip] = +e.target.value / 1000; demo.report(); }}/></label>}
      </div>
      <p className="dim">{result ? 'Review the proposed region before applying it to detent ' + (index + 1) + '.' :
        first === undefined ? 'Rest the lever at the first edge of this detent and capture it. You can also enter values below.' :
          'First edge at ' + throttleTenths(first) / 10 + '%. Move through the detent and capture the opposite edge.'}</p>
      {error && <Notice kind="warn">{error}</Notice>}
      {result && <p><b>Centre {result.position}% · Width {result.width}%</b>
        {result.width !== result.measured && <small> · Measured {result.measured}%, raised to the minimum width</small>}
      </p>}
      <div className="row">
        {!result ? <button className="btn" disabled={current === undefined} onClick={() => {
          if (current === undefined) return;
          warn('');
          if (first === undefined) capture(current);
          else {
            try { measure(measureDetent(first, current, family)); }
            catch (e) { warn(messageOf(e)); }
          }
        }}><Crosshair/>{first === undefined ? 'Capture first edge' : 'Capture second edge'}</button> :
          <button className="btn primary" onClick={() => ed.edit(b => {
            const fields = detentControls(b, at, family);
            fields.position.write(b, result.position);
            fields.width.write(b, result.width);
          }, 'static', undefined, clear)}><Check/>Apply measurement</button>}
        {first !== undefined && <button className="btn ghost" onClick={clear}>Measure again</button>}
      </div>
    </div>}
  </section>;
}

function DetentRow({ ed, family, at, index, remove }: {
  ed: Editor; family: Throttle; at: number; index: number; remove: () => void;
}) {
  const row = readDetent(ed.block, at, family);
  const fields = detentControls(ed.block, at, family);
  const lines = eventLines(row);
  return <section className="panel detent-row">
    <div className="spread"><h3>Detent {index + 1}</h3><button className="btn ghost" onClick={remove}>
      <Trash2/>{extended(ed.block, family) ? 'Remove detent' : 'Clear detent'}</button></div>
    <SettingRow ed={ed} def={{ ...fields.type, write: (b, n) => setType(b, at, family, index, n) }}/>
    {!!row.type && <>
      <SettingRow ed={ed} def={fields.position}/>
      <SettingRow ed={ed} def={fields.width}/>
      {(family === 'stecs' || row.type < 4) && <SettingRow ed={ed} def={fields.correction}/>}
      {family !== 'stecs' && <SettingRow ed={ed} def={fields.soft}/>}
      <h3>Button output</h3>
      <SettingRow ed={ed} def={fields.event}/>
      {!!row.event && <>
        <SettingRow ed={ed} def={fields.button}/>
        <SettingRow ed={ed} def={fields.pulse}/>
        {!!lines.length && <div className="detent-lines">{lines.map((line, i) => line > 128 ? null :
          <button className="binary-summary" key={line} onClick={() => ed.go('buttons', line - 1)}>
            <small>{sensorName(i % 2)}{i >= 2 && ' · secondary'}</small>
            <span className="row">{line} · {outputName(ed.block, line - 1)} <ArrowRight size={14}/></span>
          </button>)}</div>}
      </>}
    </>}
    {!row.type && <p className="dim">Choose a shape to position this detent. Off keeps the previous values for later use. {family === 'tecsXT' ? 'Clear resets known fields and preserves extra bytes.' : 'Clear removes all six bytes.'}</p>}
  </section>;
}

export function Detents({ ed, session }: { ed: Editor; session: Session }) {
  const b = ed.block;
  const detected = throttleFamily(session.productId, session.name);
  const [layout, useLayout] = useState<Throttle>(session.offlineDetents ?? detected ?? (NEW_DETENTS.read(b) ? 'tecs' : 'stecs'));
  const [more, showMore] = useState(() => activeSet(b) >= 5 || !!b.subarray(0xb10, 0xc00)
    .some((v, i) => (i >= 120 || i % 24 >= 18) && !!v));
  const [selected, pick] = useState(() => activeSet(b));
  const [row, select] = useState(0);
  const [dialog, show] = useState<'copy' | 'clear' | 'remove'>();
  const [target, destination] = useState(0);
  const [transfer, exchange] = useState(false);
  const family = session.source === 'device' && detected ? detected : layout;
  const wide = family === 'tecsXT';
  const variable = extended(b, family), expanded = more || family === 'tecs';
  const sets = wide ? 5 : variable ? 16 : expanded ? 10 : 5;
  const set = Math.min(selected, sets - 1);
  const types = typeLabels(family);
  const close = () => show(undefined);
  const chooseSet = (n: number) => { pick(n); select(0); };
  let rows: number[] = [], error = '', remaining = 0;
  try {
    rows = detentAddresses(b, set, family).slice(0, variable || wide ? 5 : expanded ? 4 : 3);
    if (variable) remaining = detentPool(b).available;
  } catch (e) { error = messageOf(e); }
  const index = Math.max(0, Math.min(row, rows.length - 1)), current = rows[index];
  if (session.source === 'device' && !detected) return <Notice>Detent editing needs a STECS or TECS controller. You can inspect stored detents in an offline profile.</Notice>;

  if (session.source === 'device' && detentLayout(session.productId) === 'unconfirmed')
    return <Notice kind="warn">Unconfirmed detent format. This USB product ID is associated with different record sizes in VKB utilities.
      The app preserves the original detents and set names. You can still edit other settings or save an untouched copy for offline inspection.</Notice>;

  return <>
    <div className="spread">
      <div><h2>Throttle detents</h2><small>Active set {activeSet(b) + 1} · {wide ? 'TECS · 0.94.52' : family.toUpperCase()}{variable && ' · ' + remaining + ' records free'}</small></div>
      <div className="row">
        <Toggle label="Enable detents" checked={!!ENABLED.read(b)} set={v => ed.edit(d => ENABLED.write(d, +v), 'static')}/>
        {session.source !== 'device' && <select aria-label="Throttle layout" value={family} onChange={e => {
          const next = e.target.value as Throttle;
          if (session.source === 'file') session.offlineDetents = next;
          useLayout(next); chooseSet(0);
        }}><option value="stecs">STECS</option><option value="tecs">TECS · 0.93.89</option>
          {session.source === 'file' && <option value="tecsXT">TECS · 0.94.52</option>}</select>}
      </div>
    </div>
    {session.source !== 'device' && <p className="dim">Choose the layout used by the original utility. Changing this view leaves the bytes unchanged.
      {' '}{wide ? 'TECS 0.94.52 uses five sets of five eight-byte records.' : 'STECS and TECS 0.93.89 use six-byte records.'}
      {' '}The formats are incompatible. Keep a separate copy of the original.</p>}
    <section className="panel detent-sets">
      <div className="spread">
        <h3>Detent sets</h3>
        {wide ? <button className="btn" onClick={() => exchange(true)}>Transfer .dtb</button> :
          family === 'tecs' ? <Toggle label="Use extended table" checked={variable} disabled={variable && activeSet(b) >= 10}
          set={v => ed.edit(d => NEW_DETENTS.write(d, +v), 'static', undefined, () => chooseSet(0))}/> :
          <Toggle label="Show extra slots" checked={more} disabled={more && activeSet(b) >= 5}
            set={v => { showMore(v); chooseSet(v ? set : Math.min(4, set)); }}/>}
      </div>
      <div className="set-picks">
        {range(sets).map(n => <button className="btn" key={n} aria-label={'Set ' + (n + 1)} aria-pressed={set === n}
          onClick={() => chooseSet(n)}>{n + 1}{activeSet(b) === n && <Check size={13}/>}</button>)}
      </div>
      <div className="row">
        <button className="btn" disabled={!!error || set === activeSet(b)} onClick={() => ed.edit(d => makeActive(d, set, family), 'static')}>
          <Check/>{set === activeSet(b) ? 'Active set' : 'Make set ' + (set + 1) + ' active'}</button>
        <button className="btn" disabled={!!error} onClick={() => { destination((set + 1) % sets); show('copy'); }}><Copy/>Copy set</button>
        <button className="btn ghost" disabled={!!error || !rows.length} onClick={() => show('clear')}><Trash2/>Clear set</button>
        {!error && <DetentClipboard ed={ed} family={family} current={set} total={sets} select={chooseSet}/>}
      </div>
      {family === 'stecs' && !expanded && <p className="dim">The standard view shows five sets of three. Set 1 is normally left free. Extra slots use the advanced STECS layout.</p>}
      {variable && <p className="dim">The extended table shares space for 64 detents across sets. Switching tables preserves the other table.</p>}
      {wide && <label className="field"><span>Set name<small>Up to 15 printable ASCII characters</small></span>
        <input aria-label="Set name" maxLength={15} value={tecsName(b, set)} onChange={e => {
          const text = e.target.value;
          ed.edit(d => renameTecs(d, set, text), 'static', 'detent-name/' + set);
        }}/></label>}
      {activeSet(b) >= sets ? <Notice kind="warn">The active set is outside this view. Choose a visible set to make active or switch layouts.</Notice> :
        variable && activeSet(b) >= 10 ? <p className="dim">Make a set from 1 to 10 active before switching to the fixed table.</p> :
        family === 'stecs' && activeSet(b) >= 5 && <p className="dim">Make a set from 1 to 5 active before hiding the extra slots.</p>}
    </section>
    {error ? <Notice kind="warn">{error}</Notice> : <>
      <LeverView key={[family, variable, set, index, current !== undefined && !!(b[current] & 7)].join('/')}
        session={session} ed={ed} family={family} rows={rows} index={index} select={select}/>
      <div className="detent-editor">
        <section className="panel detent-list">
          <h3>Set {set + 1}</h3>
          {rows.map((at, i) => {
            const entry = readDetent(b, at, family);
            return <button className="detent-select" key={at} aria-pressed={index === i} aria-label={'Detent ' + (i + 1)} onClick={() => select(i)}>
              <span>{i + 1}</span>
              <div><b>{types[entry.type] ?? 'Stored type ' + entry.type}</b><small>{entry.type ? entry.position + '% · Width ' + entry.width + '%' : 'No region'}</small></div>
            </button>;
          })}
          {variable && <button className="btn" disabled={rows.length >= 5 || !remaining}
            onClick={() => ed.edit(d => { resizeSet(d, set, { append: true }); }, 'static', undefined, () => select(rows.length))}>
            <Plus/>Add detent</button>}
        </section>
        {rows.length ? <DetentRow ed={ed} family={family} at={current} index={index} remove={() => show('remove')}/> :
          <Notice>Add the first detent to this set.</Notice>}
      </div>
      <Issues list={detentWarnings(b, family, set)}/>
    </>}
    {family === 'tecs' && <SettingGroup title="TECS hardware" fields={tecsControls} ed={ed} caption="Advanced fields interpreted from the TECS controls in VKBDevCfg. Hardware response is unverified."/>}
    {wide && transfer && <Suspense fallback={<p>Opening detent transfer…</p>}>
      <BankTransfer ed={ed} index={set} close={() => exchange(false)}/>
    </Suspense>}
    {dialog && <Modal title={dialog === 'copy' ? 'Copy this set' : dialog === 'clear' ? 'Clear this set?' : 'Remove this detent?'} onClose={close}>
      {dialog === 'copy' ? <>
        <SelectField label="Destination" value={target} set={destination} choices={range(sets).map(i => 'Set ' + (i + 1))}/>
        <p>This replaces all detents in set {target + 1}, including any extra slots. {wide && 'The set name and all eight bytes of each record will be copied. '}Button assignments are copied exactly.</p>
      </> : <p>{dialog === 'clear' ? 'Remove all detents in set ' + (set + 1) + ', including any extra slots.' :
        'Remove detent ' + (index + 1) + ' and its settings from the draft.'} You can undo this edit.</p>}
      <div className="actions"><button className="btn" onClick={close}>Cancel</button>
        <button className="btn risky" disabled={dialog === 'copy' && set === target} onClick={() => {
          const task = dialog;
          close();
          ed.edit(d => {
            if (task === 'copy') copySet(d, set, target, family);
            else if (task === 'clear') {
              const all = detentAddresses(d, set, family);
              for (let i = all.length - 1; i >= 0; i--) {
                if (variable) resizeSet(d, set, { remove: i });
                else clearDetent(d, all[i], family);
              }
            } else if (variable) resizeSet(d, set, { remove: index });
            else clearDetent(d, current, family);
          }, 'static', undefined, () => chooseSet(task === 'copy' ? target : set));
        }}>Apply to draft</button>
      </div>
    </Modal>}
  </>;
}
