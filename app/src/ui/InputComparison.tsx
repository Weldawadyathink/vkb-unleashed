import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw, Usb, X } from 'lucide-react';
import { combinedEvents, comparisonCsv, comparisonTrace, traceCsv } from '../core/comparison';
import { Tester } from '../core/tester';
import { download } from '../session';
import { eligible, getPad, openTester, padTest, pickTestInterface, released, type Active, type Game } from '../testerDevice';
import { AxisMeters, number, palette } from './AxisMeters';
import { hexId, messageOf, Notice } from './shared';

interface Row { channel: number; session: Active; axis: number }
const colour = (row: { channel: number }) => palette[row.channel - 1];
const active = (row: Row) => !row.session.gone;
const game = (g: Game) => getPad(navigator.getGamepads(), g.index, g.name);

export function InputComparison({ pads, devices, usb }: { pads: Game[]; devices: HIDDevice[]; usb: boolean }) {
  const [rows, display] = useState<Row[]>([]);
  const [busy, wait] = useState(false);
  const [problem, warn] = useState('');
  const [paused, pause] = useState(false);
  const [seconds, span] = useState(5);
  const [choosing, choose] = useState(true);
  const [clock, tick] = useState(() => performance.now());
  const [origin, start] = useState(clock);
  const owned = useRef<Row[]>([]);
  const opening = useRef(false);
  const epoch = useRef(0);
  const [, draw] = useState(0);
  const full = rows.length >= palette.length;
  const running = rows.some(active);
  const disabled = paused || busy || full;
  const has = (d: HIDDevice | number) => owned.current.some(r =>
    typeof d === 'number' ? r.session.pad === d : r.session.device === d);

  function update(next: Row[]) {
    owned.current = next;
    display(next);
  }

  useEffect(() => {
    const unplug = (event: HIDConnectionEvent | GamepadEvent) => {
      for (const { session } of owned.current) {
        if (session.gone || !('device' in event ? event.device === session.device : event.gamepad.index === session.pad)) continue;
        session.gone = true;
        void released(session);
        draw(v => v + 1);
      }
    };
    if (usb) navigator.hid.addEventListener('disconnect', unplug);
    window.addEventListener('gamepaddisconnected', unplug);
    return () => {
      epoch.current++;
      if (usb) navigator.hid.removeEventListener('disconnect', unplug);
      window.removeEventListener('gamepaddisconnected', unplug);
      for (const row of owned.current) void released(row.session);
      owned.current = [];
    };
  }, [usb]);

  // One Gamepad poll per animation frame regardless of controller count.
  // WebHID readers process every report. Limit painting to 20 frames/s.
  useEffect(() => {
    if (paused || !running) return;
    let frame = 0, lastPaint = -Infinity, rejected = 0;
    const render = () => {
      const now = performance.now();
      let list: (Gamepad | null)[] | undefined;
      for (const { session } of owned.current) {
        if (session.gone || session.pad === undefined) continue;
        try {
          list ??= navigator.getGamepads();
          const pad = getPad(list, session.pad, session.name);
          session.reader.gamepad(pad, now);
        } catch {
          session.gone = true;
          void released(session);
          draw(v => v + 1);
        }
      }
      if (now - lastPaint >= 50) {
        // Once every visible trace has aged off screen an idle USB
        // controller needs no further React updates until its next packet.
        const painting = owned.current.some(({ session: s }) =>
          s.reader.frames && lastPaint <= s.reader.last + seconds * 1000);
        const invalid = owned.current.reduce((n, r) => n + r.session.reader.rejected, 0);
        if (painting || invalid !== rejected) { lastPaint = now; rejected = invalid; tick(now); }
      }
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, [paused, running, seconds]);

  async function add(source?: HIDDevice | Game) {
    if (disabled || opening.current) return;
    const token = epoch.current;
    opening.current = true;
    wait(true); warn('');
    try {
      const chosen = source ?? await pickTestInterface();
      if (!chosen || token !== epoch.current) return;
      const isPad = 'index' in chosen;
      if (has(isPad ? chosen.index : chosen)) throw new Error('That input is already listed. Remove it before adding it again.');
      if (!isPad && !eligible(chosen)) throw new Error('Choose a VKB joystick or vendor interface.');
      const session = isPad ? padTest(game(chosen)) : await openTester(chosen);
      if (token !== epoch.current) { void released(session); return; }
      const before = owned.current;
      const channel = palette.findIndex((_, i) => !before.some(r => r.channel === i + 1)) + 1;
      session.reader.measure(false);
      if (!before.length) start(performance.now());
      update([...before, { channel, session, axis: 0 }]);
      if (before.length) choose(false);
    } catch (e) { if (token === epoch.current) warn(messageOf(e)); }
    finally { opening.current = false; if (token === epoch.current) wait(false); }
  }

  function remove(row: Row) {
    void released(row.session);
    const rest = rows.filter(r => r !== row);
    update(rest); warn('');
    if (!rest.length) { pause(false); choose(true); }
  }

  function toggle() {
    for (const { session } of rows) session.paused = !paused;
    tick(performance.now()); pause(!paused);
  }

  function reset() {
    const time = performance.now();
    const next = rows.map(row => {
      const s = row.session;
      if (s.gone) return row;
      try {
        const pad = s.pad === undefined ? undefined : getPad(navigator.getGamepads(), s.pad, s.name);
        s.reader = new Tester(s.reader.source, s.formats, pad);
        s.reader.measure(false);
      } catch { s.gone = true; void released(s); }
      return row;
    });
    update(next.filter(active));
    if (!next.some(active)) { choose(true); pause(false); }
    tick(time); start(time); warn('');
  }

  const sequence = rows.map(r => r.session.reader.eventCount).join('/');
  const log = useMemo(() => combinedEvents(rows.map(({ channel, session: { reader } }) => ({ channel, reader })), origin),
    [rows, sequence, origin]);

  return <div className="lab-run comparison">
    <div className="spread">
      <h2>Compare controllers <small>{rows.length} / {palette.length}</small></h2>
      {!!rows.length && <div className="row">
        <button className="btn" disabled={busy || (full && !choosing) || paused}
          onClick={() => choose(!choosing)}>{choosing ? 'Hide sources' : 'Add controller'}</button>
        <button className="btn" disabled={busy || (!running && !paused)} onClick={toggle}>
          {paused ? <Play/> : <Pause/>}{paused ? 'Resume all' : 'Pause all'}</button>
        <button className="btn" disabled={busy} onClick={reset}><RotateCcw/>Reset measurements</button>
      </div>}
    </div>
    {problem && <Notice kind="warn">{problem}</Notice>}
    {choosing && <section className="panel compare-picker">
      <h3>Add an input source</h3>
      <p className="dim">Select each device once. A controller can appear in both lists. USB receives individual reports and Gamepad samples on display refresh.</p>
      <div className="settings-grid">
        <div><b>Game inputs</b>
          {pads.map(g => <button key={g.index} className="tester-choice" disabled={disabled || has(g.index)}
            onClick={() => add(g)}><span>{g.name}<small>Gamepad · Slot {g.index + 1}</small></span></button>)}
          {!pads.length && <p className="tester-empty">Press a button to detect a game controller.</p>}
        </div>
        <div><b>VKB USB</b>
          {devices.map((d, i) => <button key={i} className="tester-choice" disabled={disabled || has(d)}
            onClick={() => add(d)}><span>{d.productName || 'VKB controller'}<small>USB · {hexId(d.productId)} · Interface {i + 1}</small></span></button>)}
          {usb ? <button className="btn" disabled={disabled} onClick={() => add()}><Usb/>{busy ? 'Opening…' : 'Choose another USB device'}</button> :
            <p className="tester-empty">Use desktop or a WebHID browser for USB access.</p>}
        </div>
      </div>
    </section>}
    {!!rows.length && <>
      <section className="panel history-plot">
        <div className="spread">
          <h2>Travel over time</h2>
          <div className="seg">{[2, 5, 10].map(n => <button key={n} aria-pressed={seconds === n} className={seconds === n ? 'on' : ''}
            onClick={() => span(n)}>{n} s</button>)}</div>
        </div>
        <svg viewBox="0 -3 900 266" role="img" aria-label="Controller comparison" preserveAspectRatio="none">
          <path d="M0 0H900 M0 65H900 M0 130H900 M0 195H900 M0 260H900 M180 0V260M360 0V260M540 0V260M720 0V260" className="grid"/>
          {rows.map(row => <path key={row.channel} fill="none" stroke={colour(row)} strokeWidth="1.75"
            vectorEffect="non-scaling-stroke" d={comparisonTrace(row.session.reader, row.axis, clock, seconds * 1000)}/>)}
        </svg>
        <div className="spread">
          <div className="row plot-key">{rows.map(r => <b key={r.channel} style={{ color: colour(r) }}>
            {r.channel} · {r.session.reader.axes[r.axis]?.name ?? 'No axis'}</b>)}</div>
          <button className="btn compact" disabled={!rows.some(r => r.session.reader.axes[r.axis]?.count &&
            clock - r.session.reader.last < seconds * 1000)} onClick={() => {
            const csv = traceCsv(rows.map(r => ({ channel: r.channel, reader: r.session.reader, axis: r.axis })),
              origin, clock, seconds * 1000);
            download('controller-traces.csv', new TextEncoder().encode(csv), 'text/csv');
          }}><Download/>Save traces CSV</button>
        </div>
        <small>Each trace uses its reported range, from 0% at the bottom to 100% at the top. Timing reflects local delivery.</small>
      </section>
      <div className="settings-grid compare-cards">
        {rows.map(row => <ControllerCard key={row.channel} row={row} now={clock} busy={busy}
          remove={() => remove(row)} select={n => update(rows.map(r => r === row ? { ...r, axis: n } : r))}/>)}
      </div>
      <EventList events={log}/>
    </>}
  </div>;
}

function ControllerCard({ row, now, busy, remove, select }: {
  row: Row; now: number; busy: boolean; remove: () => void; select: (n: number) => void;
}) {
  const { session, channel } = row;
  const t = session.reader, axis = t.axes[row.axis];
  const state = session.gone ? 'Disconnected' : session.paused ? 'Paused' :
    !t.frames ? 'Waiting for input' : now - t.last > 1200 ? 'Idle' : 'Receiving';
  const held = t.buttons.filter(b => b.held).map(b => b.name);
  const hats = t.hats.flatMap((value, i) => !value || value === '—' || value === 'Centre' ? [] : ['Hat ' + (i + 1) + ' · ' + value]);
  const [all, expand] = useState(false);
  const tint = colour(row);
  return <section className="panel compare-card" aria-label={'Controller ' + channel + ' · ' + session.name}>
    <div className="spread">
      <h3><span style={{ color: tint }}>{channel}</span> {session.name}</h3>
      <button className="icon-btn" disabled={busy} aria-label={'Remove controller ' + channel} onClick={remove}><X/></button>
    </div>
    <small>{t.source} · <span className={session.gone ? 'warn' : ''}>{state}</span> · {t.frames} samples{t.rejected ? ' · ' + t.rejected + ' short or invalid' : ''}</small>
    {axis ? <>
      <label className="field"><span>Trace</span>
        <select value={row.axis} aria-label={'Controller ' + channel + ' axis'} onChange={e => select(+e.target.value)}>
          {t.axes.map((a, i) => <option key={i} value={i}>{i + 1} · {a.name}</option>)}
        </select>
      </label>
      <div className="signal">
        <span className="meter" role="meter" aria-label={'Controller ' + channel + ' · ' + axis.name}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={axis.count ? +(axis.fraction() * 100).toFixed(2) : 0}>
          {!!axis.count && <>
            <i style={{ left: axis.fraction(axis.min) * 100 + '%', width: (axis.fraction(axis.max) - axis.fraction(axis.min)) * 100 + '%', background: tint }}/>
            <b style={{ width: axis.fraction() * 100 + '%', background: tint }}/>
          </>}
        </span>
        <code>{axis.count ? number(axis.value, t.source === 'USB') : '—'}</code>
        <small>{axis.count ? (axis.fraction() * 100).toFixed(1) + '%' : '—'}</small>
      </div>
    </> : <p className="dim">No axis in this input layout.</p>}
    <p className="held">{session.gone ? 'Last inputs' : 'Held'} · {[...held, ...hats].join(', ') || 'None'}</p>
    <small>{t.buttons.filter(b => b.hits).length} of {t.buttons.length} buttons tested</small>
    {!!axis && t.axes.length > 1 && <details onToggle={e => expand(e.currentTarget.open)}>
      <summary>All axis readings</summary>
      {all && <AxisMeters t={t}/>}
    </details>}
  </section>;
}

const EventList = memo(function EventList({ events }: { events: ReturnType<typeof combinedEvents> }) {
  return <section className="panel compare-events">
    <div className="spread">
      <div><h2>Button and hat events</h2><small>Latest 256 transitions across listed sources. Removing a source removes its log.</small></div>
      <button className="btn" disabled={!events.length} onClick={() =>
        download('controller-events.csv', new TextEncoder().encode(comparisonCsv(events)), 'text/csv')}>
        <Download/>Save events CSV</button>
    </div>
    {!events.length ? <p className="dim">Press a button or move a hat to start the log.</p> :
      <div className="table-scroll"><table className="lines" aria-label="Combined controller events"><thead>
        <tr><th>Time</th><th>Source</th><th>Control</th><th>Event</th><th>Held</th></tr>
      </thead><tbody>{events.map(e => <tr key={e.channel + '/' + e.seq}>
        <td>{(e.time / 1000).toFixed(3)} s</td><td style={{ color: colour(e) }}>{e.channel}<span> · {e.source}</span></td>
        <td>{e.label}</td><td>{e.change}</td><td>{e.duration === undefined ? '—' : e.duration.toFixed(1) + ' ms'}</td>
      </tr>)}</tbody></table></div>}
  </section>;
});
