import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Circle, Download, Gamepad2, Pause, Play, RotateCcw, Usb, Volume2 } from 'lucide-react';
import { hex } from '../core/bytes';
import { saveReplay, type ReplayCursor } from '../core/replay';
import { MAX_RECORDS, reportFormats, Tester, type ReportFormat } from '../core/tester';
import { BOOT_PIDS, bounded, openHidDevice, VKB_VENDOR_ID, webHidAvailable } from '../core/webhid';
import { download } from '../session';
import { Brand } from './Home';
import { OpenReplay, Replay, type ReplayFile } from './Replay';
import { Reports } from './Reports';
import { TimingPanel } from './InputTiming';
import { Sections } from './Settings';
import { hexId, messageOf, Modal, Notice, range, SelectField, Toggle } from './shared';
import './tester.css';

interface Active {
  name: string;
  reader: Tester;
  formats: ReportFormat[];
  device?: HIDDevice;
  pad?: number;
  paused: boolean;
  gone: boolean;
  off?: () => void;
}
interface Game { name: string; index: number; axes: number; buttons: number }
const gamepads = () => Array.from(navigator.getGamepads?.() ?? []).filter((g): g is Gamepad => !!g?.connected);
const eligible = (d: HIDDevice) => d.vendorId === VKB_VENDOR_ID && !BOOT_PIDS.includes(d.productId) &&
  d.collections.some(c => c.usagePage === 2 || c.usagePage === 1 && [4, 5, 8].includes(c.usage ?? 0) || (c.usagePage ?? 0) >= 0xff00);
const gameLabel = (g: Gamepad) => g.id || 'Game controller ' + (g.index + 1);

function released(s?: Active) {
  if (!s) return;
  const off = s.off;
  s.off = undefined;
  off?.();
  s.reader.capturing = false;
  if (off && s.device?.opened) return bounded(s.device.close()).catch(() => {});
}

async function openTester(device: HIDDevice) {
  await openHidDevice(device);
  try { return usbTest(device); }
  catch (e) {
    await bounded(device.close()).catch(() => {});
    throw e;
  }
}

function usbTest(device: HIDDevice) {
  const formats = reportFormats(device.collections);
  const s: Active = { name: device.productName || 'VKB device', device, formats,
    reader: new Tester('USB', formats), paused: false, gone: false };
  const input = (e: HIDInputReportEvent) => {
    if (s.gone || s.paused) return;
    s.reader.usb(e.reportId, new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength), performance.now());
  };
  device.addEventListener('inputreport', input);
  s.off = () => device.removeEventListener('inputreport', input);
  return s;
}

function padTest(g: Gamepad): Active {
  return { name: gameLabel(g), pad: g.index, formats: [], reader: new Tester('Gamepad', [], g), paused: false, gone: false };
}

function useTesterFrames(current: Active | undefined, redraw: () => void) {
  useEffect(() => {
    if (!current || current.paused || current.gone) return;
    const visibility = () => current.reader.measure(!current.paused && !document.hidden);
    if (document.hidden) visibility();
    document.addEventListener('visibilitychange', visibility);
    let frame = 0, last = -Infinity, received = -1, stale = false;
    const draw = (time: number) => {
      if (current.gone) return;
      if (!current.paused && current.pad !== undefined) {
        try {
          const pad = navigator.getGamepads()[current.pad];
          if (!pad || !pad.connected || gameLabel(pad) !== current.name) throw new Error('Controller disconnected.');
          current.reader.gamepad(pad, time);
        } catch { current.gone = true; released(current); redraw(); return; }
      }
      const { frames, rejected, last: arrived } = current.reader;
      const idle = time - arrived > 1200;
      if (time - last >= 33 && (frames + rejected !== received || idle !== stale)) {
        received = frames + rejected;
        last = time; stale = idle; redraw();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      cancelAnimationFrame(frame);
    };
  }, [current, current?.paused, current?.gone, redraw]);
}

/** No feature requests, configuration handshakes or output packets. Keep the last state available after unplug. */
export function TesterHome({ close, initial }: { close: () => void; initial?: File[] }) {
  const [dropped, setDropped] = useState(initial);
  const [pads, setPads] = useState<Game[]>([]);
  const [devices, setDevices] = useState<HIDDevice[]>([]);
  const [error, setError] = useState('');
  const [busy, wait] = useState(false);
  const [current, setCurrent] = useState<Active>();
  const [replay, openReplay] = useState<ReplayFile>();
  const [, render] = useState(0);
  const redraw = useCallback(() => render(n => n + 1), []);
  const test = useRef<Active>();
  const operation = useRef(0);
  const hasUsb = webHidAvailable();

  useEffect(() => {
    if (replay || dropped) return;
    let mounted = true;
    const scanUsb = () => {
      if (hasUsb) void bounded(navigator.hid.getDevices()).then(list => {
        if (mounted) setDevices(list.filter(eligible));
      }).catch(() => {});
    };
    const scanPads = () => {
      if (test.current || document.hidden) return;
      try {
        const fresh = gamepads().map(g => ({ name: gameLabel(g), index: g.index, axes: g.axes.length, buttons: g.buttons.length }));
        setPads(old => old.length === fresh.length && old.every((g, i) =>
          g.name === fresh[i].name && g.index === fresh[i].index && g.axes === fresh[i].axes && g.buttons === fresh[i].buttons) ? old : fresh);
      } catch { setPads([]); }
    };
    const unplug = (e: HIDConnectionEvent | GamepadEvent) => {
      const s = test.current;
      if (s && ('device' in e ? s.device === e.device : s.pad === e.gamepad.index)) {
        s.gone = true; released(s); redraw();
      }
      scanUsb(); scanPads();
    };
    if (hasUsb) {
      scanUsb();
      navigator.hid.addEventListener('connect', scanUsb);
      navigator.hid.addEventListener('disconnect', unplug);
    }
    scanPads();
    const timer = setInterval(scanPads, 850);
    window.addEventListener('gamepadconnected', scanPads);
    window.addEventListener('gamepaddisconnected', unplug);
    return () => {
      mounted = false;
      operation.current++;
      clearInterval(timer);
      if (hasUsb) {
        navigator.hid.removeEventListener('connect', scanUsb);
        navigator.hid.removeEventListener('disconnect', unplug);
      }
      window.removeEventListener('gamepadconnected', scanPads);
      window.removeEventListener('gamepaddisconnected', unplug);
      released(test.current);
    };
  }, [hasUsb, redraw, replay, dropped]);

  useTesterFrames(current, redraw);

  function enter(s?: Active) {
    released(test.current);
    test.current = s;
    setCurrent(s); setError(''); window.scrollTo(0, 0);
  }
  async function pick(device?: HIDDevice) {
    const id = ++operation.current;
    wait(true); setError('');
    try {
      if (!device) {
        const chosen = await navigator.hid.requestDevice({ filters: [{ vendorId: VKB_VENDOR_ID }] });
        if (!chosen.length || operation.current !== id) return;
        const valid = chosen.filter(eligible);
        device = valid.find(d => d.collections.some(c => c.usagePage === 1 && (c.usage === 4 || c.usage === 5))) ?? valid[0];
      }
      if (!device || !eligible(device)) throw new Error('Choose a VKB joystick or vendor interface.');
      const opened = await openTester(device);
      if (operation.current !== id) { void released(opened); return; }
      enter(opened);
      void bounded(navigator.hid.getDevices()).then(list => {
        if (operation.current === id) setDevices(list.filter(eligible));
      }).catch(() => {});
    } catch (e) { if (operation.current === id) setError(messageOf(e)); }
    finally { if (operation.current === id) wait(false); }
  }
  const back = () => {
    if (current?.reader.recording.length && !confirm('Leave and discard the capture? Save a CSV first to keep it.')) return;
    if (replay) { openReplay(undefined); window.scrollTo(0, 0); }
    else if (current) enter();
    else close();
  };
  return <div className="home input-lab">
    <header className="home-nav"><div>
      <Brand/><button type="button" className="btn subtle" onClick={back}><ArrowLeft/>{current || replay ? 'Controllers' : 'Home'}</button>
    </div></header>
    <main>
      <div className="spread">
        <div><h1>Controller tester</h1><p className="dim">{current?.name ?? replay?.name ?? 'Check inputs without loading a profile.'}</p></div>
        <span className="pill ok">Read only</span>
      </div>
      {current ? <Running session={current} redraw={redraw}/> : replay ?
        <Replay file={replay}>{(player, playing) => <PlaybackViews player={player} playing={playing}/>}</Replay> : <>
        {error && <Notice kind="warn">{error}</Notice>}
        <div className="settings-grid">
          <section className="panel">
            <h2><Gamepad2/> Game inputs</h2>
            <p className="dim">Press a button on the controller while this page is focused. Test the axes and buttons your browser exposes to games.</p>
            {pads.length ? pads.map(g => <button className="tester-choice" disabled={busy} key={g.index} onClick={() => {
              try {
                const pad = navigator.getGamepads()[g.index];
                if (!pad?.connected || gameLabel(pad) !== g.name) throw new Error('The controller changed. Select it again.');
                enter(padTest(pad));
              } catch (e) { setError(messageOf(e)); }
            }}>
              <span>{g.name}<small>Slot {g.index + 1} · {g.axes} axes · {g.buttons} buttons</small></span><ArrowRight/>
            </button>) : <p className="tester-empty">{typeof navigator.getGamepads === 'function' ? 'Waiting for a controller…' : 'Gamepad access is unavailable.'}</p>}
          </section>
          <section className="panel">
            <h2><Usb/> VKB USB</h2>
            <p className="dim">Inspect report formats and test controls directly, including VKB devices that use a different profile format.</p>
            {devices.map((d, i) => <button className="tester-choice" disabled={busy} key={i} onClick={() => void pick(d)}>
              <span>{d.productName || 'VKB controller'}<small>231D / {hexId(d.productId)} · Interface {i + 1}</small></span><ArrowRight/>
            </button>)}
            {hasUsb ? <button className="btn primary" disabled={busy} onClick={() => void pick()}>
              <Usb/>{busy ? 'Opening…' : 'Choose USB device'}</button> :
              <Notice>For direct USB access use the desktop app or a desktop Chromium browser over HTTPS.</Notice>}
          </section>
        </div>
        <OpenReplay initial={dropped} consumed={() => setDropped(undefined)} busy={busy} wait={wait} open={file => { openReplay(file); setError(''); window.scrollTo(0, 0); }}/>
        <p className="dim">Game input sampling follows the display refresh rate. USB testing checks each incoming report, including taps that end between frames.</p>
      </>}
    </main>
  </div>;
}

function Running({ session: s, redraw }: { session: Active; redraw: () => void }) {
  const [view, show] = useState(0);
  const [revision, bump] = useState(0);
  const [sound, enableSound] = useState(false);
  const audio = useRef<AudioContext>();
  const lastPress = useRef(0);
  const t = s.reader;
  const views = ['Controls', 'Axis plots', 'Event log', ...(s.device ? ['USB reports'] : []), 'Timing'];
  const idle = performance.now() - t.last > 1200;
  const { recording: saved } = t;
  const misses = t.rejected;
  const presses = t.buttons.reduce((n, button) => n + button.hits, 0);
  useEffect(() => () => { void audio.current?.close().catch(() => {}); }, []);
  useEffect(() => {
    if (lastPress.current < presses && sound && audio.current?.state === 'running') {
      // Coalesce simultaneous button presses into a single quiet confirmation click.
      const ctx = audio.current, now = ctx.currentTime;
      const node = ctx.createOscillator(), gain = ctx.createGain();
      node.frequency.value = 760; gain.gain.setValueAtTime(0.042, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.043);
      node.connect(gain); gain.connect(ctx.destination);
      node.start(now); node.stop(now + 0.045);
    }
    lastPress.current = presses;
  }, [presses, sound]);
  const [saveError, setSaveError] = useState('');
  const [audioError, setAudioError] = useState('');
  const soundChange = (on: boolean) => {
    enableSound(on); setAudioError('');
    if (!on) return;
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => { enableSound(false); setAudioError('Audio output is unavailable.'); });
    } catch { enableSound(false); setAudioError('Audio output is unavailable.'); }
  };
  return <div className="lab-run">
    <section className="panel">
      <div className="spread">
        <div className="row">
          <span className={'connection' + (s.gone ? ' src-gone' : '')}><i/>{s.gone ? 'Disconnected' : s.paused ? 'Paused' : t.source}</span>
          <small aria-label="Input rate">{!s.paused && !s.gone && !idle ? t.rate : 0} {s.device ? 'reports/s' : 'samples/s'} · {t.frames.toLocaleString()} total</small>
        </div>
        <div className="row">
          <button className="btn" disabled={s.gone || t.capturing} onClick={() => { s.paused = !s.paused; t.measure(!s.paused && !document.hidden); redraw(); }}>
            {s.paused ? <><Play/>Resume</> : <><Pause/>Pause</>}</button>
          <button className="btn" disabled={s.gone || t.capturing} onClick={() => {
            if (saved.length && !confirm('Clear the capture and all test statistics?')) return;
            const pad = s.pad === undefined ? undefined : navigator.getGamepads()[s.pad];
            if (s.pad !== undefined && !pad) return;
            s.reader = new Tester(t.source, s.formats, pad ?? undefined);
            s.paused = false; setSaveError(''); bump(n => n + 1); redraw();
          }}><RotateCcw/>Reset test</button>
          <button className="btn" disabled={s.gone || s.paused} onClick={() => {
            if (t.capturing) t.capturing = false;
            else if (!saved.length || confirm('Replace the previous capture?')) { setSaveError(''); t.startCapture(); }
            redraw();
          }}><Circle fill={t.capturing ? 'currentColor' : 'none'}/>{t.capturing ? 'Stop capture' : 'Capture'}</button>
          {!!saved.length && <button className="btn" disabled={t.capturing} onClick={() =>
            download('controller-input.csv', new TextEncoder().encode(t.csv()), 'text/csv')}><Download/>CSV · {saved.length}</button>}
          {!!saved.length && <button className="btn" disabled={t.capturing} onClick={() => {
            try { download('controller-input.vkbtest', saveReplay(t, s.device?.collections)); }
            catch (e) { setSaveError(messageOf(e)); }
          }}><Download/>Save replay</button>}
        </div>
      </div>
      {saveError && <Notice kind="warn">{saveError}</Notice>}
      <small>{s.gone ? 'Final readings are frozen. Save your capture before leaving.' :
        'Capture keeps up to ' + MAX_RECORDS.toLocaleString() + (s.device ? ' input reports' : ' samples') + ' in memory until you reset or leave.'}</small>
    </section>
    {misses > 0 && <Notice kind="warn">Ignored {misses} incomplete reports.</Notice>}
    <div className="spread">
      <Sections names={views} label="Test tools" selected={view} select={show}/>
      {!!t.buttons.length && <div className="row"><Volume2 size={15}/><Toggle label="Click on press" checked={sound} set={soundChange}/></div>}
    </div>
    {audioError && <Notice kind="warn">{audioError}</Notice>}
    <div key={revision}>
      {view === 0 && <Controls test={t} reports={() => show(3)}/>}
      {view === 1 && <Plots test={t}/>}
      {view === 2 && <EventLog test={t}/>}
      {view === views.length - 1 && <TimingPanel test={t}
        stamp={idle || s.gone || s.paused ? -t.frames - 1 : Math.floor(t.last / 250)}/>}
      {view === 3 && s.device && <Inventory reader={t} formats={s.formats} device={s.device}/>}
    </div>
  </div>;
}

const number = (value: number, raw: boolean) => Number.isFinite(value) ? raw ? String(value) : value.toFixed(4) : '—';
const palette = ['#5de3cb', '#89bdff', '#ffbc82', '#dc9dff', '#d0e577', '#ff9097', '#85e1ff', '#edeceb'];

function Controls({ test: t, reports }: { test: Tester; reports: () => void }) {
  const [index, select] = useState(0);
  const button = t.buttons[index];
  if (!t.axes.length && !t.buttons.length && !t.hats.length) return <section className="panel">
    <h2>Raw inputs</h2>
    <p className="dim">This interface does not describe individual game controls. Inspect its reports or choose another interface.</p>
    {t.source === 'USB' && <div className="row"><button className="btn" onClick={reports}>View USB reports <ArrowRight/></button></div>}
  </section>;
  return <div className={'test-controls' + (button && (t.axes.length || t.hats.length) ? ' two-panes' : '')}>
    {(!!t.axes.length || !!t.hats.length) && <section className="panel">
      <div className="spread"><h2>Axis travel</h2><small>Shaded bands show the observed range.</small></div>
      <div className="axis-bars">{t.axes.map((a, i) => {
        const colour = palette[i % palette.length];
        return <div className="signal" key={i}>
          <span title={a.name}><i style={{ background: colour }}/>{a.name}</span>
          <span className="meter" role="meter" aria-label={a.name} aria-valuemin={a.low} aria-valuemax={a.high} aria-valuenow={a.value}>
            {!!a.count && <>
              <i style={{ left: a.fraction(a.min) * 100 + '%', width: (a.fraction(a.max) - a.fraction(a.min)) * 100 + '%', background: colour }}/>
              <b style={{ width: a.fraction() * 100 + '%', background: colour }}/>
            </>}
          </span>
          <code>{a.count ? number(a.value, t.source === 'USB') : '—'}</code>
          <small>{a.count ? (a.fraction() * 100).toFixed(1) + '%' : '—'}</small>
        </div>;
      })}</div>
      {!!t.hats.length && <div className="hats">{t.hats.map((value, i) => <div key={i}><small>Hat {i + 1}</small><b>{value}</b></div>)}</div>}
    </section>}
    {!!button && <section className="panel">
      <div className="spread"><h2>Buttons</h2><small>{t.buttons.filter(b => b.held).length} held · {t.buttons.filter(b => b.hits).length} of {t.buttons.length} tested</small></div>
      <div className="tester">{t.buttons.map((b, i) => <button key={i} aria-pressed={b.held}
        className={(b.hits ? 'tested ' : '') + (index === i ? 'selected' : '')} aria-label={b.name} onClick={() => select(i)}
        title={b.name + ' · ' + b.hits + ' presses'}>{b.name.replace(/^Button /, '')}</button>)}</div>
      <div className="spread">
        <b>{button.name} · {button.held ? 'Pressed' : 'Released'}</b>
        <span>{button.hits} {button.hits === 1 ? 'press' : 'presses'} · {Math.round(button.level * 100)}% input</span>
        <small>{button.duration === undefined && !button.held ? 'Select a button to inspect it' :
          (button.held ? 'Held ' : 'Last press ') + (button.held ? t.last - button.since : button.duration!).toFixed(1) + ' ms'}</small>
      </div>
    </section>}
  </div>;
}

function Plots({ test: t }: { test: Tester }) {
  const [x, setX] = useState(0), [y, setY] = useState(Math.min(1, t.axes.length - 1));
  const [duration, seconds] = useState(5);
  const [reference, mark] = useState<number[]>();
  const [lines, select] = useState(() => new Set([x, y]));
  const [all, full] = useState(false);
  if (!t.axes.length) return <Notice>No axes are described by this interface.</Notice>;
  const trail: string[] = [];
  const names = t.axes.map((a, i) => i + 1 + ' · ' + a.name);
  const raw = t.source === 'USB';
  const ax = t.axes[x], ay = t.axes[y];
  t.trace(duration * 1000, x, y, (_, a, b) => trail.push(Math.round(a * 226) + ',' + Math.round(b * 226)));
  const plotted = all ? [...lines] : [...new Set([x, y])];
  const colour = (i: number) => palette[i % palette.length];
  const paths = plotted.map(i => {
    const path: string[] = [];
    t.trace(duration * 1000, i, i, (age, value) =>
      path.push(Math.round(900 - age * 0.9 / duration) + ',' + Math.round((1 - value) * 260)));
    return <polyline key={i} points={path.join(' ')} fill="none" stroke={colour(i)} strokeWidth="1.6" vectorEffect="non-scaling-stroke"/>;
  });
  return <>
    <div className="monitor-axes">
      <section className="panel history-plot">
        <div className="spread"><h2>Travel history</h2>
          <div className="seg">{[2, 5, 10].map(n => <button type="button" key={n} aria-pressed={n === duration}
            onClick={() => seconds(n)} className={duration === n ? 'on' : ''}>{n} s</button>)}</div>
        </div>
        <svg viewBox="0 -3 900 266" role="img" aria-label="Input history" preserveAspectRatio="none">
          <path d="M0 0H900 M0 65H900 M0 130H900 M0 195H900 M0 260H900 M180 0V260M360 0V260M540 0V260M720 0V260" className="grid"/>
          {paths}
        </svg>
        <div className="row plot-key">{plotted.map(i => <b key={i} style={{ color: colour(i) }}>{names[i]}</b>)}</div>
        <Toggle label="Choose traces independently" checked={all} set={on => { full(on); if (on) select(new Set([x, y])); }}/>
        {all && <div className="row plot-key">{names.map((name, i) =>
          <Toggle key={i} label={name} checked={lines.has(i)} disabled={!lines.has(i) && lines.size >= 8}
            set={v => { const next = new Set(lines); if (v) next.add(i); else next.delete(i); select(next); }}/>)}</div>}
      </section>
      <section className="panel plane">
        <div className="axis-pair">
          <SelectField label="X" choices={names} value={x} set={setX}/>
          <SelectField label="Y" choices={names} value={y} set={setY}/>
        </div>
        <svg viewBox="-6 -6 238 238" role="img" aria-label="Stick position">
          <rect className="scope" width="226" height="226"/>
          <path className="grid" d="M0 113H226 M113 0V226"/>
          <circle className="grid" cx="113" cy="113" r="112"/><circle className="grid" cx="113" cy="113" r="56"/>
          <polyline points={trail.join(' ')} fill="none" stroke="var(--accent-2)" strokeWidth="1.3"/>
          {reference && <circle cx={ax.fraction(reference[x]) * 226} cy={ay.fraction(reference[y]) * 226}
            r="8" stroke="#ffbc82" fill="none" strokeWidth="2"/>}
          {!!ax.count && !!ay.count && <circle cx={ax.fraction() * 226} cy={ay.fraction() * 226} r="5" fill="var(--accent)"/>}
        </svg>
        <small>Positive Y points down</small>
      </section>
    </div>
    <section className="panel travel-stats">
      <div className="spread"><h2>Travel and stability</h2>
        <button className="btn" disabled={!t.frames} onClick={() => mark(t.axes.map(a => a.value))}>Mark reference</button>
      </div>
      <p className="dim">Mark the current position to track deviation. For jitter, reset the test with the controller at rest.</p>
      <div className="table-scroll"><table className="lines"><thead>
        <tr><th>Axis</th><th>Current</th><th>Minimum</th><th>Maximum</th><th>Span</th><th>Std. dev.</th><th>Deviation</th></tr>
      </thead><tbody>
        {t.axes.map((a, i) => <tr key={i}>
          <td>{names[i]}</td><td>{a.count ? number(a.value, raw) : '—'}</td><td>{number(a.min, raw)}</td><td>{number(a.max, raw)}</td>
          <td>{a.count ? ((a.fraction(a.max) - a.fraction(a.min)) * 100).toFixed(1) + '%' : '—'}</td>
          <td>{a.count ? Math.sqrt(a.squared / a.count).toFixed(raw ? 2 : 5) : '—'}</td>
          <td>{reference && a.count ? number(a.value - reference[i], raw) : '—'}</td>
        </tr>)}
      </tbody></table></div>
    </section>
  </>;
}

function EventLog({ test: t }: { test: Tester }) {
  const events = t.recent();
  return <section className="panel">
    <div className="spread"><h2>Button and hat events</h2><small>Newest first · Last 256 changes</small></div>
    {!events.length ? <p className="dim">Press a button to start the log.</p> :
      <div className="table-scroll"><table className="lines"><thead>
        <tr><th>Time</th><th>Control</th><th>Event</th><th>Held</th></tr>
      </thead><tbody>{events.map(e => <tr key={e.seq}>
        <td>{(e.time / 1000).toFixed(3)} s</td><td>{e.label}</td><td>{e.change}</td>
        <td>{e.duration === undefined ? '—' : e.duration.toFixed(1) + ' ms'}</td>
      </tr>)}</tbody></table></div>}
  </section>;
}

function PlaybackViews({ player, playing }: { player: ReplayCursor; playing: boolean }) {
  const t = player.reader;
  const [view, show] = useState(() => t.source === 'USB' && !t.axes.length && !t.buttons.length && !t.hats.length ? 3 : 0);
  const names = ['Controls', 'Axis plots', 'Event log', ...(t.source === 'USB' ? ['USB reports'] : []),
    ...(player.monitor ? ['Input monitor'] : []), 'Timing'];
  return <>
    <div className="spread"><Sections label="Replay tools" names={names} selected={view} select={show}/></div>
    {view === 0 && <Controls test={t} reports={() => show(3)}/>}
    {view === 1 && <Plots test={t}/>}
    {view === 2 && <EventLog test={t}/>}
    {view === 3 && t.source === 'USB' && <Inventory reader={t} formats={player.capture.formats}/>}
    {view === 4 && player.monitor && <Reports live={player.monitor.snapshot()}/>}
    {view === names.length - 1 && <TimingPanel test={t} stamp={playing ? Math.floor(performance.now() / 250) : -t.frames - 1}/>}
  </>;
}

function Inventory({ reader, device, formats }: { reader: Tester; formats: ReportFormat[]; device?: HIDDevice }) {
  const [selected, select] = useState<number>();
  const ids = Array.from(reader.packets.keys());
  const id = selected !== undefined && ids.includes(selected) ? selected : ids[0];
  const packet = reader.packets.get(id);
  const save = () => {
    if (!device) return;
    const { productName, productId, vendorId, collections } = device;
    const json = JSON.stringify({ productName, productId, vendorId, collections }, (key, value) => key === 'strings' ? undefined : value, 2);
    download('vkb-usb-' + hexId(productId) + '.json', new TextEncoder().encode(json), 'application/json');
  };
  return <>
    <section className="panel">
      <div className="spread">
        <h2>{device ? 'USB interface · ' + hexId(device.vendorId) + ' / ' + hexId(device.productId) : 'Recorded USB inputs'}</h2>
        {device && <button className="btn" onClick={save}><Download/>Export descriptor</button>}
      </div>
      <p className="dim">Sizes exclude the report ID.{device && ' The JSON lists the report descriptors exposed by WebHID. It excludes captured inputs and item strings.'}</p>
      <div className="table-scroll"><table className="lines"><thead>
        <tr><th>Collection</th><th>Type</th><th>Report ID</th><th>Bytes</th><th>Controls</th><th>Received</th></tr>
      </thead><tbody>{formats.map((f, i) => <tr key={i}>
        <td>{f.usage}</td><td>{f.direction}</td><td>0x{hexId(f.id, 2)}</td>
        <td>{Math.ceil(f.bits / 8)}</td><td>{f.accessible ? f.fields.length : '—'}</td>
        <td>{f.accessible ? reader.packets.get(f.id)?.count ?? 0 : '—'}</td>
      </tr>)}</tbody></table></div>
    </section>
    <section className="panel">
      <div className="spread"><h2>Last input</h2>
        {packet && <select aria-label="Report ID" value={id} onChange={e => select(+e.target.value)}>
          {ids.map(value => <option key={value} value={value}>0x{hexId(value, 2)}</option>)}</select>}
      </div>
      {!packet ? <p className="dim">Waiting for an input report. Keyboard and pointer interfaces are excluded.</p> :
        <pre className="packets">{range(Math.ceil(packet.bytes.length / 16)).map(i =>
          <div key={i}><code>{hexId(i * 16, 3)}  </code>{hex(packet.bytes.subarray(i * 16, i * 16 + 16))}</div>)}</pre>}
    </section>
  </>;
}

/** Reuse the read-only tester on the exact interface of a live V20 read.
 * The configuration handle has already closed and must stay closed while
 * inspecting input. The draft editor remains mounted behind the dialog. */
export function DeviceTester({ device, close }: { device: HIDDevice; close: () => void }) {
  const [current, show] = useState<Active>();
  const [error, warn] = useState('');
  const [closing, finish] = useState(false);
  const [, render] = useState(0);
  const redraw = useCallback(() => render(n => n + 1), []);
  const owner = useRef<Active>();
  useTesterFrames(current, redraw);
  useEffect(() => {
    let mounted = true, gone = false;
    const unplug = (e: HIDConnectionEvent) => {
      if (e.device !== device) return;
      gone = true;
      const s = owner.current;
      if (!s) { warn('Controller disconnected. Read the controller again.'); return; }
      s.gone = true;
      void released(s);
      redraw();
    };
    const guard = (e: BeforeUnloadEvent) => {
      if (owner.current?.reader.recording.length) { e.preventDefault(); e.returnValue = true; }
    };
    const begin = async () => {
      try {
        const allowed = await bounded(navigator.hid.getDevices());
        if (!mounted || gone) return;
        if (!allowed.includes(device) || !eligible(device)) throw new Error('The original controller interface is unavailable. Use Controller tester on the home screen to pick a joystick interface.');
        const test = await openTester(device);
        if (!mounted || gone) { await released(test); return; }
        owner.current = test;
        show(test);
      } catch (e) { if (mounted && !gone) warn(messageOf(e)); }
    };
    navigator.hid.addEventListener('disconnect', unplug);
    window.addEventListener('beforeunload', guard);
    void begin();
    return () => {
      mounted = false;
      navigator.hid.removeEventListener('disconnect', unplug);
      window.removeEventListener('beforeunload', guard);
      void released(owner.current);
      owner.current = undefined;
    };
  }, [device, redraw]);
  const leave = async () => {
    if (closing || current?.reader.recording.length && !confirm('Discard the recorded input? Choose Cancel to save it first.')) return;
    finish(true);
    await released(owner.current);
    owner.current = undefined;
    close();
  };
  return <Modal title="Test controller inputs" wide onClose={leave} locked={closing}>
    <p>{device.productName} · Live controller output. Unsaved changes in your draft have no effect here.</p>
    {error ? <Notice kind="warn">{error}</Notice> : !current ? <p role="status">Opening input reports…</p> :
      <div className="input-lab device-test"><Running session={current} redraw={redraw}/></div>}
    <div className="actions"><button className="btn" disabled={closing} onClick={leave}>Return to draft</button></div>
  </Modal>;
}
