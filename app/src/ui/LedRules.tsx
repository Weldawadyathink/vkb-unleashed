import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Copy, Lightbulb, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Editor } from '../App';
import { hex } from '../core/bytes';
import { restoreRange } from '../core/device';
import type { LiveState } from '../core/input';
import { channelFlags, channelMask, eventSettings, eventTitle, ledCount, maskColor, matchesInput, moveEvent, newEvent,
  setRgb, type Lamp, type RGB } from '../core/lighting';
import { LED_COLOR_MODES, LED_MODES, ledCss, ledEvent, type LedEvent } from '../core/schema';
import { createNgLight, moveNgLight, ngLight, ngLights, ngLightSettings, type NgLightTable } from '../core/v20Lighting';
import { Color } from './Color';
import { Settings } from './Settings';
import { range } from './shared';

export function ChannelGrid({ ed }: { ed: Pick<Editor, 'block' | 'edit'> }) {
  return <section className="panel">
    <h3>Base LED channels</h3>
    <p className="dim">Enable channels present on each base light. Higher LED numbers use all three channels.</p>
    <table className="channel-grid">
      <thead><tr><th>LED</th><th colSpan={3}>Color 1</th><th colSpan={3}>Color 2</th></tr></thead>
      <tbody>{range(8).map(i => <tr key={i}><th scope="row">{i}</th>
        {channelFlags(ed.block, i).map((def, j) =>
          <td key={j}><label className={'channel-' + j % 3}>{['R', 'G', 'B'][j % 3]}
            <input type="checkbox" aria-label={def.label} checked={!!def.read(ed.block)}
              onChange={e => ed.edit(d => def.write(d, +e.target.checked), 'static')}/></label></td>)}</tr>)}</tbody>
    </table>
  </section>;
}

export function Preview({ lamp, b }: { lamp: Lamp; b: Uint8Array }) {
  const one = maskColor(lamp.c1, channelMask(b, lamp.led, 0)), two = maskColor(lamp.c2, channelMask(b, lamp.led, 1));
  const mix = one.map((n, i) => Math.min(7, n + two[i])) as RGB;
  const colors = lamp.mode ? [[one], [two], [one, two], [two, one], [mix], [one], [two]][lamp.colorMode] ?? [one, two] : [[0, 0, 0] as RGB];
  return <div className="lamp-preview">
    <span className="bulbs">{colors.map((rgb, i) => <i key={i} style={{ background: ledCss(rgb), color: ledCss(rgb) }}/>)}</span>
    <span><b>{lamp.led === 0 ? 'System LED' : 'LED ' + lamp.led}</b>
      <small>{LED_MODES[lamp.mode]} · {LED_COLOR_MODES[lamp.colorMode]}</small></span>
  </div>;
}

export function LedRules({ ed, live = null, test, clipboard, table, openLogic, openLine }: {
  ed: Pick<Editor, 'block' | 'original' | 'edit' | 'index'>; table?: NgLightTable;
  live?: LiveState | null; test?: (e: LedEvent) => void;
  openLogic?: (record: number) => void;
  openLine?: (index: number, tab: number) => void;
  clipboard?: (index: number, select: (index: number) => void) => ReactNode;
}) {
  const b = ed.block;
  const count = table ? ngLights[table].count : ledCount(b);
  const [index, select] = useState(() => ed.index !== undefined && ed.index >= 0 && ed.index < count ? ed.index : 0), [all, show] = useState(false), [filter, search] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = list.current, row = container?.querySelector('[aria-pressed=true]');
    if (!row || !container) return;
    const view = container.getBoundingClientRect(), active = row.getBoundingClientRect();
    container.scrollTop += Math.min(0, active.top - view.top) + Math.max(0, active.bottom - view.bottom);
  }, [index]);
  const events = useMemo(() => range(count).map(i => table ? ngLight(b, table, i) : ledEvent(b, i)), [b, table, count]);
  const e = events[index], { at } = e;
  const last = live?.monitor.lastPress?.control;
  const fields = table ? ngLightSettings(b, table, index) : eventSettings(b, index);
  const create = (d: Uint8Array, i: number, clone?: number) =>
    table ? createNgLight(d, table, i, clone) : newEvent(d, i, clone);
  const filtered = events.filter(entry => (all || !entry.empty || entry.index === index) &&
    (entry.index + 1 + ' ' + eventTitle(entry) + ' led ' + entry.led).toLowerCase().includes(filter.trim().toLowerCase()));
  const priority = events.filter(other => !other.empty && other.led === e.led && other.index > index);
  const slot = events.find(entry => entry.empty);
  const add = (clone?: number) => {
    if (!slot) return;
    ed.edit(d => create(d, slot.index, clone), 'static', undefined, () => { search(''); select(slot.index); });
  };
  const move = (to: number) => {
    ed.edit(d => table ? moveNgLight(d, table, index, to) : moveEvent(d, index, to),
      'static', undefined, () => { search(''); select(to); });
  };
  const bytes = b.subarray(at, at + 6);
  const changed = bytes.some((v, i) => v !== ed.original[at + i]);
  return <div className="mapping-layout">
    <section className="panel line-browser">
      <div className="line-filters">
        <input aria-label="Find LED rule" placeholder="Trigger or LED" value={filter} onChange={ev => search(ev.target.value)}/>
        <select aria-label="Show LED rules" value={+all} onChange={ev => show(!!+ev.target.value)}>
          <option value="0">In use</option><option value="1">All {events.length}</option>
        </select>
      </div>
      <div className="line-list led-list" ref={list}>
        {filtered.map(item => <button key={item.index} aria-label={'Rule ' + (item.index + 1)}
          aria-pressed={index === item.index} onClick={() => select(item.index)} className={matchesInput(item, live) ? 'held' : ''}>
          <code>{item.index + 1}</code>
          <span>{item.empty ? 'Empty' : eventTitle(item)}
            {!item.empty && <small>LED {item.led} · {LED_MODES[item.mode]}</small>}</span>
          <i style={{ background: ledCss(maskColor(item.colorMode === 1 ? item.c2 : item.c1,
            channelMask(b, item.led, item.colorMode === 1 ? 1 : 0))) }}/>
        </button>)}
        {filtered.length === 0 && <div className="empty">No matching rules.</div>}
      </div>
      <button className="btn add-rule" disabled={!slot} onClick={() => add()}><Plus/>Add rule</button>
    </section>
    <div className="line-detail">
      <div className="spread">
        <h2>Rule {index + 1} {changed && <span className="pill ok">Edited</span>}</h2>
        <div className="row">
          <button className="icon-btn" aria-label="Move rule up" disabled={!index || e.empty} onClick={() => move(index - 1)}><ChevronUp/></button>
          <button className="icon-btn" aria-label="Move rule down" disabled={index === events.length - 1 || e.empty} onClick={() => move(index + 1)}><ChevronDown/></button>
          {clipboard?.(index, n => { search(''); show(true); select(n); })}
          <button className="btn" disabled={!slot || e.empty} onClick={() => add(index)}><Copy/>Duplicate</button>
          <button className="btn" disabled={e.empty} onClick={() => ed.edit(d => d.fill(0, at, at + 6), 'static')}><Trash2/>Clear</button>
        </div>
      </div>
      {e.empty ? <section className="panel">
        <h3>Empty rule</h3>
        <p className="dim">Choose a condition and the colors to display while it’s active.</p>
        <button className="btn" onClick={() => ed.edit(d => create(d, index), 'static')}><Plus/>Create here</button>
      </section> : <>
        <Preview b={b} lamp={e}/>
        <div className="mapping-panels" key={index}>
          <section className="panel">
            <h3>Condition {matchesInput(e, live) !== undefined &&
              <span className={'pill ' + (matchesInput(e, live) ? 'ok' : '')}>{matchesInput(e, live) ? 'Input active' : 'Idle'}</span>}</h3>
            <Settings ed={ed} fields={fields.source}/>
            {openLine && e.type >= 5 && e.type <= 7 && e.param >= 1 && e.param <= 128 &&
              <button className="link" onClick={() => openLine(e.param - 1, [1, 2, 0][e.type - 5])}>
                Open {['physical contact', 'virtual line', 'logical line'][e.type - 5]} {e.param}</button>}
            {e.type === 5 && !!last && last !== e.param &&
              <button className="btn" onClick={() => ed.edit(d => fields.source[1].write(d, last), 'static')}>Use last contact {last}</button>}
            {openLogic && e.type === 20 && e.param >= 1 && e.param <= 30 && <button className="link" onClick={() => openLogic(e.param - 1)}>Open Boolean record {e.param}</button>}
            {!!priority.length && <p className="dim">{table ? 'Later rules on LED' : 'Higher priority on LED'} {e.led} · {priority.map(p => p.index + 1).join(', ')}</p>}
            <h3>Output</h3>
            <Settings ed={ed} fields={fields.effect}/>
            {test && <button className="btn" onClick={() => test(e)}><Lightbulb/>Test this effect</button>}
          </section>
          <section className="panel">
            {([0, 1] as const).map(n => <Color key={n} name={'Color ' + (n + 1)} value={n ? e.c2 : e.c1}
              mask={channelMask(b, e.led, n)} set={rgb => ed.edit(d => setRgb(d, at, 9 * n, rgb), 'static', 'rgb-' + at + '-' + n)}/>)}
          </section>
        </div>
      </>}
      <div className="binary-summary"><code>{hex(bytes)}</code>
        <button className="btn ghost" disabled={!changed} onClick={() => ed.edit(d => restoreRange(d, ed.original, at, 6))}><RotateCcw/>Reset rule</button>
      </div>
    </div>
  </div>;
}
