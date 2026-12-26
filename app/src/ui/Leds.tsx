import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Copy, Lightbulb, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Editor } from '../App';
import { firmwareWord } from '../core/block';
import { hex } from '../core/bytes';
import { restoreRange } from '../core/device';
import type { LiveState } from '../core/input';
import {
  channelMask, createGauge, eventSettings, eventTitle, gaugeAt, gaugeSettings, ledCount, ledFrame, lightingSettings, maskColor,
  matchesInput, moveEvent, newEvent, rgbValue, setRgb, type Lamp, type RGB,
} from '../core/lighting';
import { LED_COLOR_MODES, LED_MODES, ledCss, ledEvent, type LedEvent } from '../core/schema';
import { flag } from '../core/settings';
import { exclusive, type Session } from '../session';
import type { DeviceActions } from './operations';
import { RecordClipboard } from './RecordClipboard';
import { Color } from './Color';
import { Sections, Settings } from './Settings';
import { Modal, Notice, NumberField, range, SelectField } from './shared';

type Testing = { session: Session; actions: DeviceActions };
type View = Testing & { ed: Editor; live: LiveState | null };

export function Leds(props: View) {
  const [tab, select] = useState(0);
  const [test, preview] = useState<Lamp>();
  return <>
    <div className="spread">
      <Sections names={['Event rules', 'Axis indicators', 'Hardware', 'Test lights']} label="Lighting tools" selected={tab} select={select}/>
      {tab === 0 && <small>Higher rule numbers take priority on the same LED.</small>}
    </div>
    {tab === 0 && <Rules {...props} test={preview}/>}
    {tab === 1 && <Gauges ed={props.ed}/>}
    {tab === 2 && <Hardware ed={props.ed}/>}
    {tab === 3 && <LampTest {...props}/>}
    {test && <Modal title={'Test LED ' + test.led} onClose={() => preview(undefined)}>
      <Preview lamp={test} b={props.ed.block}/>
      <Notice>This sends only the selected lighting effect. Profile changes stay in the editor. The controller may ignore its saved rules for this LED until you reconnect or restart.</Notice>
      <div className="actions">
        <button className="btn" onClick={() => preview(undefined)}>Cancel</button>
        <button className="btn primary" onClick={() => { preview(undefined); send(props, [test]); }}>Send light test</button>
      </div>
    </Modal>}
  </>;
}

function send({ session, actions }: Testing, lights: Lamp[], done?: () => void) {
  actions.run(progress => exclusive(session, async () => {
    progress('Sending LED test…');
    await session.transport!.send(ledFrame(lights, firmwareWord(session.original)));
  }), () => {
    done?.();
    actions.notify(session.source === 'demo' ? 'LED test sent to the simulator.' :
      'LED test sent. Reconnect or restart to restore saved rules.');
  });
}

function Preview({ lamp, b }: { lamp: Lamp; b: Uint8Array }) {
  const one = maskColor(lamp.c1, channelMask(b, lamp.led, 0)), two = maskColor(lamp.c2, channelMask(b, lamp.led, 1));
  const mix = one.map((n, i) => Math.min(7, n + two[i])) as RGB;
  const colors = lamp.mode ? [[one], [two], [one, two], [two, one], [mix], [one], [two]][lamp.colorMode] ?? [one, two] : [[0, 0, 0] as RGB];
  return <div className="lamp-preview">
    <span className="bulbs">{colors.map((rgb, i) => <i key={i} style={{ background: ledCss(rgb), color: ledCss(rgb) }}/>)}</span>
    <span><b>{lamp.led === 0 ? 'System LED' : 'LED ' + lamp.led}</b>
      <small>{LED_MODES[lamp.mode]} · {LED_COLOR_MODES[lamp.colorMode]}</small></span>
  </div>;
}

function Rules({ ed, live, session, test }: View & { test: (e: LedEvent) => void }) {
  const [index, select] = useState(() => ed.index !== undefined && ed.index >= 0 && ed.index < ledCount(ed.block) ? ed.index : 0), [all, show] = useState(false), [filter, search] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = list.current, row = container?.querySelector('[aria-pressed=true]');
    if (!row || !container) return;
    const view = container.getBoundingClientRect(), active = row.getBoundingClientRect();
    container.scrollTop += Math.min(0, active.top - view.top) + Math.max(0, active.bottom - view.bottom);
  }, [index]);
  const b = ed.block;
  const events = useMemo(() => range(ledCount(b)).map(i => ledEvent(b, i)), [b]);
  const e = events[index], { at } = e;
  const fields = eventSettings(b, index);
  const filtered = events.filter(entry => (all || !entry.empty || entry.index === index) &&
    (entry.index + 1 + ' ' + eventTitle(entry) + ' led ' + entry.led).toLowerCase().includes(filter.trim().toLowerCase()));
  const priority = events.filter(other => !other.empty && other.led === e.led && other.index > index);
  const slot = events.find(entry => entry.empty);
  const add = (clone?: number) => {
    if (!slot) return;
    ed.edit(d => newEvent(d, slot.index, clone), 'static', undefined, () => { search(''); select(slot.index); });
  };
  const move = (to: number) => {
    ed.edit(d => moveEvent(d, index, to), 'static', undefined, () => select(to));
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
          <i style={{ background: ledCss(item.colorMode === 1 ? item.c2 : item.c1) }}/>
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
          <RecordClipboard area="leds" ed={ed} index={index} select={n => { search(''); show(true); select(n); }}/>
          <button className="btn" disabled={!slot || e.empty} onClick={() => add(index)}><Copy/>Duplicate</button>
          <button className="btn" disabled={e.empty} onClick={() => ed.edit(d => d.fill(0, at, at + 6), 'static')}><Trash2/>Clear</button>
        </div>
      </div>
      {e.empty ? <section className="panel">
        <h3>Empty rule</h3>
        <p className="dim">Choose a condition and the colors to display while it’s active.</p>
        <button className="btn" onClick={() => ed.edit(d => newEvent(d, index), 'static')}><Plus/>Create here</button>
      </section> : <>
        <Preview b={b} lamp={e}/>
        <div className="mapping-panels" key={index}>
          <section className="panel">
            <h3>Condition {matchesInput(e, live) !== undefined &&
              <span className={'pill ' + (matchesInput(e, live) ? 'ok' : '')}>{matchesInput(e, live) ? 'Input active' : 'Idle'}</span>}</h3>
            <Settings ed={ed} fields={fields.source}/>
            {!!priority.length && <p className="dim">Higher priority on LED {e.led} · {priority.map(p => p.index + 1).join(', ')}</p>}
            <h3>Output</h3>
            <Settings ed={ed} fields={fields.effect}/>
            {session.transport && <button className="btn" onClick={() => test(e)}><Lightbulb/>Test this effect</button>}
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

function Gauges({ ed }: { ed: Editor }) {
  const [n, select] = useState(0);
  const at = gaugeAt(n), fields = gaugeSettings(n), b = ed.block;
  const bytes = b.subarray(at, at + 12), empty = bytes.every(v => v === 0);
  const names = ['Downward', 'Center', 'Upward', 'Over limit'];
  return <>
    <div className="spread">
      <Sections names={range(4).map(i => 'Indicator ' + (i + 1))} selected={n} select={select} label="Linear indicator"/>
      <div className="row">
        <button className="btn" disabled={!bytes.some((v, j) => ed.original[at + j] !== v)} onClick={() => ed.edit(d => restoreRange(d, ed.original, at, 12))}><RotateCcw/>Reset</button>
        <button className="btn" disabled={empty} onClick={() => ed.edit(d => d.fill(0, at, at + 12), 'static')}><Trash2/>Clear</button>
      </div>
    </div>
    {empty ? <section className="panel">
      <h3>Assign an LED strip</h3>
      <p>Show axis travel on a serial LED strip. Each of the four indicators can have its own source, center zone, limit and colors.</p>
      <div className="row"><button className="btn" onClick={() => ed.edit(d => createGauge(d, n), 'static')}><Plus/>Set up indicator</button></div>
    </section> : <div className="settings-grid" key={n}>
      <section className="panel">
        <h3>Axis indicator {n + 1}</h3>
        <Settings ed={ed} fields={fields}/>
        <div className="binary-summary"><code>{hex(bytes)}</code></div>
      </section>
      {[0, 2].map(start => <section className="panel" key={start}>
        {[start, start + 1].map(j => <Color name={names[j]} key={j} value={rgbValue(b, at, 5 + 9 * j)}
          set={v => ed.edit(d => setRgb(d, at, 5 + 9 * j, v), 'static', 'gauge-' + n + '-' + j)}/>)}
      </section>)}
    </div>}
  </>;
}

function Hardware({ ed }: { ed: Editor }) {
  return <div className="settings-grid">
    <section className="panel">
      <h3>Serial LEDs</h3>
      <Settings ed={ed} fields={lightingSettings}/>
      <p className="dim">Match the LED chain on your hardware. Configure its port and starting address under <button className="link" onClick={() => ed.go('device', 5)}>Ports</button> and <button className="link" onClick={() => ed.go('device', 4)}>Modules</button>.</p>
    </section>
    <section className="panel">
      <h3>Base LED channels</h3>
      <p className="dim">Enable channels present on each base light. Higher LED numbers use all three channels.</p>
      <table className="channel-grid">
        <thead><tr><th>LED</th><th colSpan={3}>Color 1</th><th colSpan={3}>Color 2</th></tr></thead>
        <tbody>{range(8).map(i => <tr key={i}><th scope="row">{i}</th>
          {range(6).map(j => {
            const name = ['Red', 'Green', 'Blue'][j % 3];
            const def = flag('LED ' + i + ' color ' + (j < 3 ? 1 : 2) + ' ' + name, 0x3b0 + i, j);
            return <td key={j}><label className={'channel-' + j % 3}>{name[0]}
              <input type="checkbox" aria-label={def.label} checked={!!def.read(ed.block)}
                onChange={e => ed.edit(d => def.write(d, +e.target.checked), 'static')}/></label></td>;
          })}</tr>)}</tbody>
      </table>
    </section>
  </div>;
}

function LampTest({ ed, session, actions }: View) {
  const [lamp, set] = useState<Lamp>({ led: 10, c1: [0, 4, 3], c2: [0, 0, 6], mode: 1, colorMode: 0 });
  const [count, length] = useState(1);
  const [sent, remember] = useState<Lamp[]>([]);
  const change = (patch: Partial<Lamp>) => set(prev => ({ ...prev, ...patch }));
  const preview = (off = false) => {
    const lights = off ? sent.map(s => ({ ...s, mode: 0 })) : range(count).map(i => ({ ...lamp, led: lamp.led + i }));
    send({ session, actions }, lights, () => remember(off ? [] : lights));
  };
  return <>
    <Notice>Tests are temporary and do not edit your profile. Tested LEDs may ignore their saved rules until the controller restarts. Blinking modes can flash rapidly.</Notice>
    <div className="settings-grid">
      <section className="panel">
        <h3>Temporary light test</h3>
        <Preview b={ed.block} lamp={lamp}/>
        <NumberField label="First LED" min={0} max={127} value={lamp.led} set={led => { change({ led }); length(Math.min(count, 128 - led)); }}/>
        <NumberField label="LED count" min={1} max={Math.min(30, 128 - lamp.led)} value={count} set={length}/>
        <SelectField label="Light mode" value={lamp.mode} set={mode => change({ mode })} choices={LED_MODES.slice(0, 6)}/>
        <SelectField label="Color mode" value={lamp.colorMode} set={colorMode => change({ colorMode })} choices={LED_COLOR_MODES.slice(0, 7)}/>
        <div className="row">
          <button className="btn primary" disabled={!session.transport} onClick={() => preview()}><Lightbulb/>Send test</button>
          <button className="btn" disabled={!sent.length} onClick={() => preview(true)}>Turn off last test</button>
        </div>
        {!session.transport && <p className="dim">Open a controller to send test colors.</p>}
        {!!sent.length && <p className="dim">Last test · {sent.map(l => l.led).join(', ')}</p>}
      </section>
      <section className="panel">
        {(['c1', 'c2'] as const).map((key, n) => <Color key={key} name={'Color ' + (n + 1)} value={lamp[key]} set={v => change({ [key]: v })}/>)}
      </section>
    </div>
  </>;
}
