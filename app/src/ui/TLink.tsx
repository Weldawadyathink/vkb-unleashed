import { Background } from './Background';
import { useEffect, useRef, useState } from 'react';
import { Cable, Link2, Save, Unlink } from 'lucide-react';
import type { Editor } from '../App';
import {
  HEARTBEAT, LINK_LABELS, linkDefaults, linkLine, linkUnsupported, padButtons, routeBrake, sourceButtons, SOURCE_NAMES, validateLink,
  type LinkConfig, type LinkRoute, type LinkStream,
} from '../core/link';
import { physicalFunction } from '../core/schema';
import { axisInfo } from '../core/input';
import { LinkSources, useLinkSource } from './LinkSources';
import type { OpenWorkspace } from './WorkspaceList';
import { openGranted, pickController, WebHidTransport } from '../core/webhid';
import { canReadStrings, readMetadata } from '../usbMetadata';
import { runLink } from '../tlink';
import type { Session } from '../session';
import type { DeviceActions } from './operations';
import { messageOf, Notice, NumberField, Toggle } from './shared';
import { findPad, useGamepads, type PadRef } from './useGamepads';
import { useLive } from './useLive';
import { ExtraBars } from './ExtraBars';
import { PedalControls } from './PedalSetup';
import { MockStick } from '../core/mock';

const keyFor = (s: Session) => 'vkb-unleashed:link:' + (s.unit || s.source);

function stored(s: Session) {
  try { return validateLink(JSON.parse(localStorage.getItem(keyFor(s)) ?? 'null')); }
  catch { return linkDefaults(s.original); }
}

export function TLink({ ed, session, actions, changed, workspaces }: {
  ed: Editor; session: Session; actions: DeviceActions; changed: boolean; workspaces: OpenWorkspace[];
}) {
  const [config, update] = useState(() => stored(session));
  const [confirmed, confirm] = useState(false), [error, warn] = useState('');
  const [pad, choose] = useState<PadRef>();
  const [owned, connect] = useState<WebHidTransport>();
  const shared = useLinkSource(session, workspaces, false);
  const borrowed = shared.selected?.session.transport;
  const other = borrowed instanceof WebHidTransport ? borrowed : owned;
  const pads = useGamepads();
  const [picking, pending] = useState(false);
  const mounted = useRef(false);
  const { routes, register } = config;
  const usePad = routes.some(r => r.source === 'pad'), useVkb = routes.some(r => r.source === 'vkb');
  const selected = pad && pads.find(p => p.index === pad.index && p.id === pad.id);
  const demo = session.source === 'demo';
  const advertised = session.capability?.tLink;
  const refusal = linkUnsupported(session.original, session.transport, advertised);
  useEffect(() => { confirm(false); }, [config, session.transport, session.original, session.capability, other, shared.problem]);
  let issue = '';
  try {
    validateLink(config);
    if (routes.every(r => r.source === 'off')) issue = 'Choose at least one source.';
    else if (usePad && !selected) issue = 'Select the source gamepad.';
    else if (usePad && selected) padButtons(config, selected);
    if (useVkb && !other?.connected) issue = 'Choose a second VKB device.';
    if (useVkb && shared.problem) issue = shared.problem;
  } catch (e) { issue = messageOf(e); }
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!owned) return;
    const disconnect = (e: HIDConnectionEvent) => {
      if (e.device === owned.device) { connect(undefined); warn('VKB source disconnected.'); }
    };
    navigator.hid.addEventListener('disconnect', disconnect);
    return () => { navigator.hid.removeEventListener('disconnect', disconnect); void owned.close(); };
  }, [owned]);
  const release = shared.select;
  useEffect(() => {
    if (!useVkb) { connect(undefined); release(undefined); }
  }, [useVkb, release]);

  const set = (i: number, fields: Partial<LinkRoute>) => {
    const list: LinkConfig['routes'] = [...routes];
    list[i] = { ...list[i], ...fields };
    update({ ...config, routes: list });
  };

  async function source() {
    warn(''); pending(true);
    try {
      const device = await pickController();
      if (!device || !mounted.current) return;
      if (session.transport instanceof WebHidTransport && session.transport.device === device)
        throw new Error('Choose a different controller for the input.');
      if (shared.open(device)) return;
      const t = await openGranted(device);
      if (!mounted.current) await t.close();
      else connect(t);
    } catch (e) { warn(messageOf(e)); }
    finally { pending(false); }
  }

  function start() {
    warn('');
    actions.run((progress, _repick, interact) => runLink(session, config, progress, (stream, signal) =>
      interact<string | undefined>('T-Link active', finish => <Active session={session} config={config} stream={stream} signal={signal}
        pad={usePad ? selected : undefined} source={useVkb ? other : undefined} finish={finish}/>), useVkb ? shared.selected?.session : undefined),
    () => actions.notify('T-Link stopped. Sent a neutral button report.'), () => confirm(false));
  }

  return <>
    <div className="spread">
      <div><h2>Virtual pedal controls</h2><small>Target · {session.name}</small></div>
      <button className="btn" onClick={() => {
        try {
          localStorage.setItem(keyFor(session), JSON.stringify(validateLink(config)));
          actions.notify('Saved link settings for this target on this computer.'); warn('');
        } catch (e) { warn(messageOf(e)); }
      }}><Save/>Save routing</button>
    </div>
    {session.source === 'file' ?
      <Notice>You can set up brakes in this draft. Connect a compatible controller to send live T-Link input.</Notice> :
      refusal && <Notice kind="warn">{refusal}</Notice>}
    <div className="settings-grid link-control">
      {routes.map((r, i) => {
        const name = LINK_LABELS[i], line = linkLine(register, r.target);
        return <section className="panel" key={i}>
          <h3>{name}</h3>
          <label className="field"><span>Source</span>
            <select aria-label={name + ' source'} value={r.source} onChange={e => set(i, { source: e.target.value as LinkRoute['source'] })}>
              {Object.entries(SOURCE_NAMES).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
            </select>
          </label>
          {(r.source === 'pad' || r.source === 'vkb') && <NumberField label={name + ' input'} value={r.input} min={1} max={128} set={input => set(i, { input })}/>}
          {r.source === 'key' && <label className="field"><span>Press a key here</span><input type="text" readOnly aria-label={name + ' key'} value={r.key}
            onKeyDown={e => {
              if (e.code === 'Tab' || e.code === 'Escape') return;
              e.preventDefault(); e.stopPropagation();
              if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[A-Za-z0-9]{1,32}$/.test(e.code)) set(i, { key: e.code });
            }}/></label>}
          <NumberField label={name + ' target'} value={r.target} min={1} max={8 * (17 - register)} set={target => set(i, { target })}/>
          <div className="binary-summary"><small>Stored function · {physicalFunction(session.original, line - 1).kind}</small>
            <button className="link" onClick={() => ed.go('buttons', line - 1)}>Line {line} →</button>
          </div>
        </section>;
      })}
      <section className="panel">
        <h3>Target range</h3>
        <NumberField label="Basic register" min={1} max={16} value={register} set={v => {
          const clamp = (r: LinkRoute) => ({ ...r, target: Math.min(r.target, 8 * (17 - v)) });
          update({ register: v, routes: [clamp(routes[0]), clamp(routes[1])] });
        }}/>
        <p>The first target starts on line {linkLine(register, 1)}. This routing setting leaves the controller profile unchanged.</p>
        <button className="link" onClick={() => ed.go('device', 5)}>Inspect virtual register →</button>
      </section>
    </div>
    <PedalControls ed={ed} config={config} session={session} route={line => {
      try { update(routeBrake(config, line)); warn(''); }
      catch (e) { warn(messageOf(e)); }
    }}/>
    {changed && session.source !== 'file' &&
      <Notice>Starting a link uses stored controller settings. The draft takes effect after a verified write.</Notice>}
    {usePad && <section className="panel">
      <h3>Gamepad input</h3>
      <select className="full" value={selected?.index ?? -1} aria-label="Source gamepad" onChange={e => {
        const p = pads.find(item => item.index === +e.target.value);
        choose(p && { id: p.id, index: p.index });
      }}>
        <option value={-1}>Choose a gamepad…</option>
        {pads.map(p => <option key={p.index} value={p.index}>{p.index + 1} · {p.id} · {p.buttons.length} buttons</option>)}
      </select>
      <p>Press a button on the source gamepad to make it visible. Choose a device other than the target.</p>
    </section>}
    {useVkb && <section className="panel">
      <h3>VKB input device</h3>
      {shared.selected ? <div className="spread"><b>#{shared.selected.id} · {shared.selected.session.name}</b>
        <button className="btn" onClick={() => release(undefined)}>Release source</button></div> :
        other ? <div className="spread"><b>{other.name}</b><button className="btn" onClick={() => connect(undefined)}>Disconnect source</button></div> : <>
          <LinkSources source={shared} clear={() => warn('')} disabled={picking}/>
          <button className="btn" disabled={picking} onClick={source}><Cable/>Choose source device</button>
        </>}
      <p>Routes numbered joystick buttons from report 1. Keep the source connected while T-Link is active.</p>
    </section>}
    <section className="panel link-start">
      <div className="spread"><h3>Run T-Link</h3>
        {!demo && canReadStrings(session) && <button className="btn" disabled={picking} onClick={() => actions.run(async progress => {
          progress('Reading USB capabilities…');
          await readMetadata(session, 'info');
        }, () => warn(''))}>Check T-Link support</button>}
      </div>
      {!demo && advertised && <Notice kind="ok">The controller advertises T-Link over USB. Check that the stored profile uses your selected lines.</Notice>}
      {!demo && !refusal && advertised === undefined && <p className="dim">{session.capability ?
        'USB information did not include a T-Link capability. Verify support before starting.' :
        'Optional USB information can confirm support. On the web, choose the same target in the second picker.'}</p>}
      <p>Your pedal profile determines how it responds. For differential braking, route Brake to the line that controls the virtual brake axis and check BrakeV on the two brake outputs.</p>
      <p>{window.unleashed ? 'The link can run in the background. Focused keys and on-screen buttons release when this window loses focus.' :
        'Keep this page visible while playing. Hiding it stops the link. Keys and on-screen buttons release when this window loses focus.'}</p>
      {!demo && !refusal && <Toggle label="My target supports T-Link and its stored profile uses these lines." checked={confirmed} set={confirm}/>}
      {demo && <Notice>{session.transport instanceof MockStick && session.transport.model === 'rudder' ?
        'The simulated pedals use line 1 to apply both brakes. Move yaw to see the split between Y and Z.' :
        'Demo sends button reports to a simulator. Choose the T-Rudder demo to see differential braking.'}</Notice>}
      {(error || issue) && <Notice kind="warn">{error || issue}</Notice>}
      <div className="row"><button className="btn primary" disabled={!!(refusal || issue || picking) || (!demo && !confirmed)} onClick={start}>
        <Link2/>Start link</button>
        <button className="btn" onClick={() => { update(linkDefaults(session.original)); warn(''); }}>Use profile register</button>
      </div>
    </section>
  </>;
}

type Running = {
  session: Session;
  config: LinkConfig;
  stream: LinkStream;
  signal: AbortSignal;
  finish: (reason: string | undefined) => void;
  pad?: PadRef;
  source?: WebHidTransport;
};

function Active({ session, config, stream, signal, finish, pad, source }: Running) {
  const live = useLive(session);
  const [mask, display] = useState(0), [sent, count] = useState(0);
  const manual = useRef<(i: number, down: boolean) => void>(() => {});
  const finished = useRef(false);
  const stop = (reason?: string) => {
    if (finished.current) return;
    finished.current = true;
    finish(reason);
  };

  useEffect(() => {
    let padMask = 0, vkbMask = 0, keys = 0, pointer = 0, last = 0;
    const update = () => {
      const current = padMask | vkbMask | keys | pointer;
      if (last === current || finished.current) return;
      last = current; stream.set(current); display(current);
    };
    manual.current = (i, down) => {
      pointer = down ? pointer | 1 << i : pointer & ~(1 << i);
      update();
    };
    function keyboard(e: KeyboardEvent) {
      if (e.code === 'Escape') { e.preventDefault(); stop(); return; }
      if (e.type === 'keydown' && (e.repeat || e.ctrlKey || e.metaKey || e.altKey)) return;
      config.routes.forEach((route, i) => {
        if (route.source === 'key' && route.key === e.code) {
          e.preventDefault();
          keys = e.type === 'keydown' ? keys | 1 << i : keys & ~(1 << i);
        }
      });
      update();
    }
    const blur = () => { keys = 0; pointer = 0; update(); };
    const hidden = () => { if (!window.unleashed && document.hidden) stop(); };
    const leave = () => { stop(); void stream.close().catch(() => {}); };
    const failed = () => stop('The target stopped accepting input.');
    const poll = () => {
      if (finished.current || !pad) return;
      try { padMask = padButtons(config, findPad(pad)); update(); }
      catch (e) { stop(messageOf(e)); }
    };
    const off = source?.onInput((report, bytes) => {
      if (report !== 1) return;
      try { vkbMask = sourceButtons(config, bytes); update(); }
      catch (e) { stop(messageOf(e)); }
    });
    const beat = setInterval(() => {
      if (source && !source.connected) stop('Source controller disconnected.');
      if (!finished.current) stream.heartbeat();
    }, HEARTBEAT);
    const tick = setInterval(() => count(stream.sent), 500);
    const sample = pad && setInterval(poll, 8);
    window.addEventListener('keydown', keyboard);
    window.addEventListener('keyup', keyboard);
    window.addEventListener('blur', blur);
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', hidden);
    signal.addEventListener('abort', failed);
    if (signal.aborted) failed();
    hidden(); poll();
    return () => {
      off?.(); clearInterval(sample); clearInterval(tick); clearInterval(beat);
      window.removeEventListener('keydown', keyboard);
      window.removeEventListener('keyup', keyboard);
      window.removeEventListener('blur', blur);
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', hidden);
      signal.removeEventListener('abort', failed);
    };
  }, [session, config, stream, signal, finish, source, pad]);

  return <>
    <div className="spread"><b>{session.name}</b><small>Sent {sent} reports</small></div>
    <div className="link-holds">
      {config.routes.map((r, i) => {
        const content = <>
          <small>{LINK_LABELS[i]} · line {linkLine(config.register, r.target)}</small>
          <strong>{mask & 1 << i ? 'Pressed' : r.source === 'manual' ? 'Hold to press' : r.source === 'off' ? 'Off' : 'Released'}</strong>
          <small>{r.source === 'key' ? r.key : r.source === 'manual' || r.source === 'off' ? SOURCE_NAMES[r.source] :
            (r.source === 'vkb' ? 'VKB' : 'Gamepad') + ' button ' + r.input}</small>
        </>;
        const active = !!(mask & 1 << i);
        return r.source === 'manual' ? <button key={i} className={active ? 'on' : ''} aria-pressed={active} aria-label={'Hold ' + LINK_LABELS[i]}
          onPointerDown={e => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId); manual.current(i, true);
          }}
          onLostPointerCapture={() => manual.current(i, false)}
          onPointerUp={() => manual.current(i, false)} onPointerCancel={() => manual.current(i, false)}
          onKeyDown={e => { if (e.code === 'Space' || e.code === 'Enter') manual.current(i, true); }}
          onKeyUp={e => { if (e.code === 'Space' || e.code === 'Enter') manual.current(i, false); }}
          onBlur={() => manual.current(i, false)}>{content}</button> :
          <div key={i} className={active ? 'on' : ''} role="status">{content}</div>;
      })}
    </div>
    {session.transport instanceof MockStick && session.transport.model === 'rudder' && <Yaw stick={session.transport}/>}
    {live && <div className="row">{live.axes.map((v, i) => {
      const axis = axisInfo(session.original, i);
      return axis.enabled ? <span className="pill" key={i}>{axis.name} · {v}</span> : null;
    })}</div>}
    <ExtraBars session={session}/>
    <p className="dim">Press Escape or stop the link to release both buttons and return to the editor.</p>
    <div className="actions"><Background stop={stop}/><button className="btn primary" onClick={() => stop()}><Unlink/>Stop link</button></div>
  </>;
}

function Yaw({ stick }: { stick: MockStick }) {
  const [yaw, setYaw] = useState(0);
  useEffect(() => {
    stick.axes[0] = 0.5 + yaw / 200;
    stick.report();
    return () => { stick.axes[0] = 0.5; };
  }, [stick, yaw]);
  return <label className="row">Simulated yaw
    <input type="range" min="-100" max="100" value={yaw} onChange={e => setYaw(+e.target.value)}/>
    <span>{yaw}%</span>
  </label>;
}
