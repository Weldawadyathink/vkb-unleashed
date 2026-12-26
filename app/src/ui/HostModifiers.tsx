import { LinkBindings, initialBindings } from './LinkBindings';
import { unavailableBindings } from '../core/linkIni';
import { Background } from './Background';
import { useEffect, useReducer, useRef, useState } from 'react';
import { ArrowRight, Keyboard, Radio, Unlink } from 'lucide-react';
import type { Editor } from '../App';
import { globalShift, globalSub } from '../core/device';
import { hostKeys, ModifierKeys, modifiers, shiftBit, type HostKey, type KeyBinding } from '../core/modifiers';
import { WebHidTransport } from '../core/webhid';
import { sourceMask } from '../core/zlink';
import type { Session } from '../session';
import { modifierIssue, runModifiers, type ModifierRelay } from '../zlink';
import type { DeviceActions } from './operations';
import { Settings } from './Settings';
import { messageOf, Notice, NumberField, Toggle } from './shared';

interface Props { ed: Editor; session: Session; actions: DeviceActions; changed: boolean }

export function HostModifiers({ ed, session, actions, changed }: Props) {
  const [bindings, bind] = useState(() => initialBindings(session));
  const [confirmed, confirm] = useState(false);
  const [keep, retain] = useState(false);
  const [local, listen] = useState(false);
  const [port, setPort] = useState(23177);
  const localPort = local && window.unleashed?.modifierInput ? port : undefined;
  const mask = sourceMask(ed.block);
  const problem = modifierIssue(session);
  const enabled = (index: number) => !!(mask & shiftBit(index));
  const missing = unavailableBindings(bindings, mask);
  const change = (i: number, patch: Partial<KeyBinding>) => bind(bindings.map((b, n) => {
    if (i !== n) return b;
    // Only suggest a destination when activating a previously unbound key.
    // A profile change must never reroute a configured key to a different bit.
    if (b.key === 'Off' && patch.key && !enabled(b.index) && mask)
      return { key: patch.key, index: modifiers.findIndex((_, index) => enabled(index)) };
    return { ...b, ...patch };
  }));
  useEffect(() => { confirm(false); }, [session.original, session.transport, changed, bindings, keep, localPort]);

  function start() {
    actions.run((progress, _repick, interact) => runModifiers(session, progress, relay =>
      interact<string | undefined>('Host modifiers active', finish =>
        <Active session={session} relay={relay} bindings={bindings} keep={keep} port={localPort} finish={finish}/>), localPort),
    () => {
      listen(false);
      actions.notify('Modifier link stopped. All global modifiers released.');
    }, () => { listen(false); confirm(false); });
  }

  return <>
    <h2>Send modifiers to {session.name}</h2>
    <p className="intro">Use on-screen switches or hold a key to change the active layer on one controller.</p>
    <div className="cols bus-pair">
      <section className="panel">
        <h3>Controller settings</h3>
        <Settings ed={ed} fields={[globalShift, globalSub]}/>
        <p className="dim">Global Shift enables shifts 1 and 2. Global SubShift enables subshifts 1–7. Changing these flags edits the draft.</p>
        {changed ? <Notice>Review and write your changes or discard the draft before starting.</Notice> :
          problem ? <Notice>{problem}</Notice> :
          <Notice kind="ok">The stored profile accepts {mask === 3 ? 'shifts' : mask === 0x7f00 ? 'subshifts' : 'both groups'}.</Notice>}
      </section>
      <section className="panel">
        <h3><Keyboard size={18}/> Keyboard bindings</h3>
        {bindings.map(({ key, index }, i) => <div className="host-binding" key={i}>
          <select aria-label={'Host key ' + (i + 1)} value={key} disabled={!mask}
            onChange={e => change(i, { key: e.target.value as HostKey })}>
            {hostKeys.map(k => <option key={k}>{k}</option>)}
          </select>
          <ArrowRight size={16}/>
          <select aria-label={'Send modifier ' + (i + 1)} value={index} disabled={!mask || key === 'Off'}
            onChange={e => change(i, { index: +e.target.value })}>
            {!enabled(index) && <option value={index} disabled>{modifiers[index]} · disabled</option>}
            {modifiers.map((m, n) => enabled(n) && <option value={n} key={n}>{m}</option>)}
          </select>
        </div>)}
        {missing.length > 0 && <Notice kind="warn">Disabled in this profile · {missing.join(', ')}. Change the binding or enable the modifier before starting.</Notice>}
        <LinkBindings session={session} bindings={bindings} mask={mask} apply={bind} notify={actions.notify}/>
        <p className="dim">Both sides of the keyboard work. Only the selected keys are tracked while this window has focus. Tab still moves focus.</p>
      </section>
    </div>
    <section className="panel bus-run">
      <h3>Run modifier link</h3>
      <p>Starting checks the stored profile and sends a neutral state. This link never saves settings to the controller. Stop it before unplugging.</p>
      {window.unleashed ? <Toggle label="Keep on-screen switches active while using another window" checked={keep} set={retain}/> :
        <p className="dim">Keep this tab visible. Hiding it stops the link.</p>}
      {window.unleashed?.modifierInput && <>
        <Toggle label="Accept VKB-Link modifiers from a local program" checked={local} set={listen}/>
        {local && <div className="host-port">
          <NumberField label="Local TCP port" value={port} set={setPort} min={1024} max={65535}/>
          <Notice kind="warn">Any program on this computer can set modifiers through 127.0.0.1 while this link runs. Use only with trusted software.
            A client must send a valid frame at least every 15 seconds.</Notice>
        </div>}
      </>}
      {session.source === 'device' && !problem && !changed && <Toggle checked={confirmed} set={confirm} label="I have checked the controller’s shifted assignments."/>}
      <div className="actions">
        <button className="btn primary" disabled={changed || !!problem || missing.length > 0 || (session.source === 'device' && !confirmed)} onClick={start}>
          <Radio/>Start modifier link</button>
      </div>
    </section>
  </>;
}

const statusText = {
  waiting: 'Waiting for a client', connected: 'Client connected', invalid: 'Invalid input, client disconnected',
  timeout: 'Client timed out', error: 'Listener stopped',
};

function Active({ session, relay, bindings, keep, port, finish }: {
  session: Session; relay: ModifierRelay; bindings: KeyBinding[]; keep: boolean; port?: number; finish: (reason?: string) => void;
}) {
  const finished = useRef(false);
  const [local, setLocal] = useState(relay.local);
  const [, sync] = useReducer((n: number) => n + 1, 0);
  const stop = (reason?: string) => {
    if (finished.current) return;
    finished.current = true;
    finish(reason);
  };
  useEffect(() => {
    const keys = new ModifierKeys(bindings);
    const keyboard = (ev: KeyboardEvent) => {
      if (ev.code === 'Escape' && ev.type === 'keydown') { ev.preventDefault(); stop(); return; }
      if (ev.repeat || finished.current) return;
      const word = keys.change(ev.code, ev.type === 'keydown');
      if (word === undefined) return;
      relay.update('keyboard', word);
      sync();
    };
    const blur = () => {
      keys.clear();
      relay.update('keyboard', 0);
      if (!keep) relay.update('switches', 0);
      sync();
    };
    const hidden = () => {
      if (!document.hidden) return;
      if (!window.unleashed) stop();
      else blur();
    };
    const pagehide = () => { stop(); void relay.close().catch(() => {}); };
    const failed = () => stop(messageOf(relay.signal.reason));
    const check = () => {
      if (port !== undefined) setLocal(relay.local);
      const t = session.transport;
      if (t instanceof WebHidTransport && !t.connected) stop(session.name + ' disconnected.');
    };
    const timer = setInterval(check, 200);
    window.addEventListener('pagehide', pagehide);
    window.addEventListener('keydown', keyboard);
    window.addEventListener('keyup', keyboard);
    window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', hidden);
    relay.signal.addEventListener('abort', failed);
    if (relay.signal.aborted) failed();
    hidden(); check();
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', pagehide);
      window.removeEventListener('keydown', keyboard);
      window.removeEventListener('keyup', keyboard);
      window.removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', hidden);
      relay.signal.removeEventListener('abort', failed);
    };
  }, [relay, session, bindings, keep, port]);
  const active = bindings.filter(b => b.key !== 'Off');
  return <>
    <div className="row bus-path"><b>{session.source === 'demo' ? 'Simulator' : 'Computer'}</b><ArrowRight size={17}/><b>{session.name}</b></div>
    <p>Click to latch a switch. The light stays on while any input holds that modifier.</p>
    <div className="host-switches">{modifiers.map((name, i) => {
      const bit = shiftBit(i);
      const held = !!(relay.shifts & bit);
      return <button key={i} className={'btn ' + (held ? 'primary' : '')} disabled={!(bit & relay.mask)}
        aria-label={name} aria-pressed={!!(relay.state('switches') & bit)}
        onClick={() => { relay.update('switches', relay.state('switches') ^ bit); sync(); }}>
        {name}<span>{!(bit & relay.mask) ? 'Disabled' : (relay.state('switches') & bit) ? 'Latched' : held ? 'Held' : 'Off'}</span>
      </button>;
    })}</div>
    {active.length > 0 && <div className="row">{active.map(({ key, index }, n) =>
      <span key={n} className="pill">{key} → {modifiers[index]}</span>)}</div>}
    {port !== undefined && <div className="row host-port" role="status">
      <code>127.0.0.1:{port}</code>
      <span className={'pill' + (local?.state === 'connected' ? ' ok' : '')}>{statusText[local?.state ?? 'waiting']}</span>
    </div>}
    <p className="dim">{keep ? 'Keyboard inputs release when this window loses focus.' : 'Switches and keys release when this window loses focus.'}
      {port !== undefined && ' Local input can continue in the background.'} Press Escape to stop.</p>
    <div className="actions">
      <button className="btn" disabled={!relay.state('switches')} onClick={() => { relay.update('switches', 0); sync(); }}>Clear switches</button>
      <Background stop={stop}/><button className="btn primary" onClick={() => stop()}><Unlink/>Stop modifier link</button>
    </div>
  </>;
}
