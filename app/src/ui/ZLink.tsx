import { LinkPairFile } from './LinkPairFile';
import { pairMismatch, type LinkPair } from '../core/linkIni';
import { LinkSources, useLinkSource } from './LinkSources';
import type { OpenWorkspace } from './WorkspaceList';
import { Background } from './Background';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Cable, Network, Radio, Unlink } from 'lucide-react';
import type { Editor } from '../App';
import { BLOCK_SIZE, formatName, profileSizes } from '../core/block';
import { hex } from '../core/bytes';
import { DEMOS } from '../core/demoCatalog';
import { globalShift, globalSub, virtualBus } from '../core/device';
import { modifiers, shiftBit } from '../core/modifiers';
import { HostModifiers } from './HostModifiers';
import { MockStick } from '../core/mock';
import { moduleBase } from '../core/modules';
import { pickController, WebHidTransport } from '../core/webhid';
import { modules, parsePid, pidText, receivers, setupReceiver, setupSource, showAddress, sourceAddress, sourceIssue,
  type Receiver } from '../core/zlink';
import { connectDemo, connectDevice, type Session } from '../session';
import { pairIssue, runBus, type BusRelay } from '../zlink';
import type { DeviceActions } from './operations';
import { Sections } from './Settings';
import { messageOf, Notice, NumberField, Toggle } from './shared';

type Props = { ed: Editor; session: Session; actions: DeviceActions; changed: boolean };
const steps = ['Connect controllers', 'Source setup', 'Target setup', 'Host modifiers'];
const identity = (s: Session) => s.name + (s.productId ? ' · ' + pidText(s.productId) : '');
const offline = 'Open the target controller over USB to run a link. You can prepare either profile offline.';

export function ZLink({ ed, session, actions, changed, workspaces }: Props & { workspaces: OpenWorkspace[] }) {
  const demo = session.source === 'demo';
  const [tab, pick] = useState(session.source === 'file' || session.productId === DEMOS.gnx.pid ? 1 : 0);
  const [owned, select] = useState<Session>();
  const shared = useLinkSource(session, workspaces, true);
  const source = shared.selected?.session ?? owned;
  const [size, format] = useState<number>(BLOCK_SIZE);
  const [confirmed, confirm] = useState(false);
  const [note, warn] = useState('');
  const current = receivers(session.original);
  const [expected, expectPair] = useState<LinkPair>();
  const mismatch = pairMismatch(expected, source?.productId, session.productId);
  const issue = mismatch || shared.problem || (source ? pairIssue(session, source) : '');
  useEffect(() => { confirm(false); }, [session.original, session.transport, source, tab, changed, issue, expected]);
  useEffect(() => {
    const t = owned?.transport;
    if (!t) return;
    const gone = (ev: HIDConnectionEvent) => {
      if (t instanceof WebHidTransport && ev.device === t.device) {
        select(undefined);
        warn('Source disconnected. Reconnect it to run the link again.');
      }
    };
    navigator.hid?.addEventListener('disconnect', gone);
    return () => { navigator.hid?.removeEventListener('disconnect', gone); void t.close(); };
  }, [owned]);

  function choose() {
    warn('');
    actions.run(async progress => {
      progress('Choose a different device as the source…');
      if (demo) return connectDemo(false, undefined, 'gnx');
      const device = await pickController();
      if (!device) return null;
      if (session.transport instanceof WebHidTransport && session.transport.device === device)
        throw new Error('Choose a different controller as the source.');
      const problem = pairMismatch(expected, device.productId, session.productId);
      if (problem) throw new Error(problem);
      if (shared.open(device)) return null;
      progress('Reading the source controller…');
      const s = await connectDevice(device, size);
      if (s && s.unit === session.unit) {
        await s.transport?.close();
        throw new Error('This is the same physical controller. Choose another unit.');
      }
      return s;
    }, value => { if (value) select(value); });
  }

  function start(other: Session) {
    warn('');
    actions.run((progress, _repick, interact) => runBus(session, other, progress, relay =>
      interact<string | undefined>('Z-Link active', finish => <Active target={session} source={other} relay={relay} finish={finish}/>)),
    () => actions.notify('Controller link stopped.'), () => confirm(false));
  }

  return <>
    <div className="spread"><Sections names={steps} selected={tab} select={pick} label="Link setup"/></div>
    {tab === 3 && <HostModifiers ed={ed} session={session} actions={actions} changed={changed}/>}
    {tab === 1 && <SourceSetup ed={ed} session={session} actions={actions} address={expected?.source}/>}
    {tab === 2 && <TargetSetup ed={ed} session={session} actions={actions}
      address={source?.productId ?? expected?.source} mismatch={mismatch}/>}
    {(tab === 2 || tab === 1 && !session.productId) && <LinkPairFile source={source?.productId} target={session.productId}
      expected={expected} usePair={expectPair}/>}
    {tab === 0 && <>
      <div className="spread"><div><h2>Virtual controller bus</h2>
        <small>Route inputs to a second controller and return its global shifts.</small></div>
      </div>
      {session.source === 'file' && <Notice>{offline}</Notice>}
      {demo && <Notice>{session.productId === DEMOS.gunfighter.pid ?
        'Try the GNX and Gunfighter pairing from the manual. Both controllers and the data are simulated.' :
        'The Gunfighter MCG Pro demo has a matching receiver. To pair this demo, add a receiver for the GNX in Target setup, then review the demo write.'}</Notice>}
      <div className="cols bus-pair">
        <section className="panel">
          <h4>Source · sends controls</h4>
          {source ? <>
            <h3>{identity(source)}</h3>
            <p>Controller address <b>{showAddress(sourceAddress(source.original))}</b> · Virtual bus {virtualBus.read(source.original) ? 'on' : 'off'}</p>
            {shared.selected && <p className="dim">Workspace #{shared.selected.id} stays open when this link ends.</p>}
            <div className="row"><button className="btn" onClick={() => {
              if (shared.selected) shared.select(undefined);
              else select(undefined);
            }}><Unlink/>{shared.selected ? 'Release source' : 'Disconnect source'}</button></div>
          </> : <>
            <h3>Choose a second controller</h3>
            <LinkSources source={shared} clear={() => warn('')}/>
            <p className="dim">Check the sending controller’s stored profile in Source setup before linking.</p>
            {!demo && <label className="field"><span>Source format</span>
              <select value={size} onChange={e => format(+e.target.value)}>
                {profileSizes.map(s => <option key={s} value={s}>{formatName(s)} · {s} bytes</option>)}
              </select></label>}
            <div className="row"><button className="btn" disabled={!session.transport || (demo &&
              (session.productId === DEMOS.gnx.pid || shared.choices.some(row => row.session.productId === DEMOS.gnx.pid)))} onClick={choose}>
              <Cable/>{demo ? 'Connect GNX demo' : 'Choose source device'}</button></div>
          </>}
        </section>
        <section className="panel">
          <h4>Target · receives controls</h4>
          <h3>{identity(session)}</h3>
          {current.length === 0 && <p>No virtual receiver in the stored profile.</p>}
          {current.map(d => <p key={d.index}>Module {d.index + 1} · <b>{d.address}</b> · {d.axes} axes
            {d.count > 0 && ' · Lines ' + d.start + '–' + d.end}</p>)}
          <div className="row"><button className="link" onClick={() => pick(2)}>Set up target →</button>
            <button className="link" onClick={() => ed.go('device', 4)}>Inspect modules →</button></div>
        </section>
      </div>
      <LinkPairFile source={source?.productId} target={session.productId} expected={expected} usePair={expectPair}/>
      <section className="panel bus-run">
        <h3><Network size={18}/> Run Z-Link</h3>
        <p>{window.unleashed ? 'Keep this window open. The link can run in the background.' :
          'Keep this tab visible. Switching away stops the link.'} This forwards USB input between the two controllers. The relay does not save settings to either one.</p>
        {note && <Notice kind="warn">{note}</Notice>}
        {changed && <Notice>Review your changes or discard them before linking. Both stored profiles will be checked again.</Notice>}
        {issue && <Notice kind="warn">{issue}</Notice>}
        {!demo && source && !issue && !changed && <Toggle checked={confirmed} set={confirm} label="I have checked both profiles and the receiving module’s bindings."/>}
        <div className="actions"><button className="btn primary" disabled={!source || changed || !!issue || (!demo && !confirmed)}
          onClick={() => source && start(source)}><Radio/>Start Z-Link</button></div>
      </section>
    </>}
  </>;
}

function Product({ value, change, locked }: { value: string; change: (s: string) => void; locked: boolean }) {
  const pid = parsePid(value);
  return <>
    <label className="field"><span>Source USB product ID<small>Four hexadecimal digits</small></span>
      <input aria-label="Source USB product ID" value={value} readOnly={locked} maxLength={6}
        placeholder="2234" onChange={e => change(e.target.value.toUpperCase())}/></label>
    <div className="binary-summary"><span>Address high · low</span><code>{pid ? showAddress(pid) : '—'}</code></div>
  </>;
}

type Setup = Omit<Props, 'changed'> & { address?: number };

function SourceSetup({ ed, session, actions, address }: Setup) {
  const [custom, change] = useState('');
  const fixed = session.productId ?? address;
  const value = fixed ? pidText(fixed) : custom;
  const [shift, enable] = useState(!!globalShift.read(ed.block));
  const [sub, enableSub] = useState(!!globalSub.read(ed.block));
  const pid = parsePid(value);
  const next = ed.block.slice();
  let error = '';
  try { setupSource(next, pid, shift, sub); } catch (e) { error = messageOf(e); }
  const ready = !error && !next.some((n, i) => n !== ed.block[i]);
  return <>
    <h2>Send from {session.name}</h2>
    <p className="intro">Use this step with the sending controller open. Its own product ID becomes the bus address.</p>
    <div className="cols">
      <section className="panel">
        <h3>Source address</h3>
        <Product value={value} change={change} locked={!!fixed}/>
        <p className="dim">Current address · {showAddress(sourceAddress(ed.block))}</p>
        <p>Virtual bus over USB · {virtualBus.read(ed.block) ? 'on' : 'will turn on'}</p>
      </section>
      <section className="panel">
        <h3>Receive from target</h3>
        <Toggle label="Global Shift 1 and 2" checked={shift} set={enable}/>
        <Toggle label="Global SubShift 1–7" checked={sub} set={enableSub}/>
        <p className="dim">Select which modifiers should return from the receiving controller. Leave both off for one-way input.</p>
        {error && <Notice>{error}</Notice>}
        {ready && <Notice kind="ok">{sourceIssue(session.original, pid) ? 'Draft configured. Review and write this profile.' :
          'This draft has the requested source settings.'}</Notice>}
        <div className="actions"><button className="btn primary" disabled={!!error || ready}
          onClick={() => ed.edit(b => setupSource(b, pid, shift, sub), 'static', undefined, () =>
            actions.notify('Source settings added to the draft. Review before writing.'))}>Apply to draft</button></div>
      </section>
    </div>
    <p className="intro">After writing and verifying the source, open the target controller and set up its receiver with the same address.</p>
  </>;
}

function TargetSetup({ ed, session, actions, address, mismatch }: Setup & { mismatch: string }) {
  const slots = modules(ed.block);
  const [custom, change] = useState(session.source === 'demo' ? pidText(DEMOS.gnx.pid) : '');
  const value = address ? pidText(address) : custom;
  const [settings, update] = useState(() => ({
    index: slots.findIndex(d => !d.type), first: 9, registers: 2, axes: 8, trim: false,
  }));
  const bind = (changes: Partial<typeof settings>) => update({ ...settings, ...changes });
  const plan: Receiver = { ...settings, pid: parsePid(value) };
  const { first, registers, axes, index, trim } = plan;
  let problem = mismatch;
  if (!problem) {
    try { setupReceiver(ed.block.slice(), plan); } catch (e) { problem = messageOf(e); }
  }
  const at = index >= 0 ? moduleBase(index) : 0;
  const occupied = index >= 0 && !slots[index].type && ed.block.subarray(at, at + 16).some(Boolean);
  const existing = receivers(ed.block).find(d => d.address === showAddress(plan.pid));
  const start = (first - 1) * 8 + 1;
  function apply() {
    ed.edit(b => setupReceiver(b, plan), 'static', undefined, () =>
      actions.notify('Receiver added to the draft. Check the module and button bindings before writing.'));
  }
  return <>
    <h2>Receive on {session.name}</h2>
    <p className="intro">Add the source as a Generic device on the Virtual port. The target polls it at 8 ms.</p>
    <div className="cols">
      <section className="panel">
        <h3>Receiving module</h3>
        <Product value={value} change={change} locked={!!address}/>
        <label className="field"><span>Module slot</span>
          <select aria-label="Module slot" value={index} onChange={e => bind({ index: +e.target.value })}>
            {index < 0 && <option value={-1}>No empty slots</option>}
            {slots.map(d => <option key={d.index} disabled={!!d.type} value={d.index}>{d.index + 1} · {d.type ? d.name : 'Empty'}</option>)}
          </select></label>
        {occupied && <Notice kind="warn">This disabled slot still has data. Applying the receiver will replace its 16 bytes in the draft.</Notice>}
        <p className="dim">You can edit an existing receiver or customize axis bindings under Device settings.</p>
        <button className="link" onClick={() => ed.go('device', 4)}>Inspect modules →</button>
      </section>
      <section className="panel">
        <h3>Inputs</h3>
        <NumberField label="First register" min={1} max={16} value={first} set={first => bind({ first })}/>
        <NumberField label="Register count" min={0} max={16} value={registers} set={registers => bind({ registers })}/>
        {registers > 0 && first + registers <= 17 && <p className="dim">Uses lines {start}–{start + 8 * registers - 1}. Existing button bindings on those lines will apply.</p>}
        <NumberField label="Received axes" min={0} max={8} value={axes} set={axes => bind({ axes, trim: trim && axes === 8 })}/>
        <Toggle label="Use the manual’s GNX trim example" disabled={axes !== 8} checked={trim} set={trim => bind({ trim })}/>
        <p className="dim">{trim ? 'Source axes 4, 7 and 8 trim target axes 7, 1 and 2.' :
          'Set axis roles in Modules after applying. The trim example requires eight received axes.'}</p>
        {existing && !mismatch ? <Notice kind="ok">Module {existing.index + 1} already receives this address in the draft.</Notice> :
          problem && <Notice kind={value ? 'warn' : 'info'}>{index < 0 ? 'All module slots are in use.' : problem}</Notice>}
        <div className="actions"><button className="btn primary" disabled={!!problem} onClick={apply}>Add receiver to draft</button></div>
      </section>
    </div>
  </>;
}

function Active({ target, source, relay, finish }: {
  target: Session; source: Session; relay: BusRelay; finish: (reason?: string) => void;
}) {
  const finished = useRef(false);
  const [now, tick] = useState(() => performance.now());
  const demo = target.transport instanceof MockStick ? target.transport : null;
  const stop = (reason?: string) => {
    if (finished.current) return;
    finished.current = true;
    finish(reason);
  };
  useEffect(() => {
    const hidden = () => { if (!window.unleashed && document.hidden) stop(); };
    const pagehide = () => { stop(); void relay.close().catch(() => {}); };
    const failed = () => stop(messageOf(relay.signal.reason));
    const escape = (ev: KeyboardEvent) => { if (ev.code === 'Escape') { ev.preventDefault(); stop(); } };
    const check = () => {
      for (const s of [source, target]) {
        if (s.transport instanceof WebHidTransport && !s.transport.connected) {
          stop(s.name + ' disconnected.'); return;
        }
      }
      tick(performance.now());
    };
    const timer = setInterval(check, 200);
    window.addEventListener('pagehide', pagehide);
    window.addEventListener('keydown', escape);
    document.addEventListener('visibilitychange', hidden);
    relay.signal.addEventListener('abort', failed);
    if (relay.signal.aborted) failed();
    hidden(); check();
    return () => {
      if (demo) demo.demoShifts = 0;
      clearInterval(timer);
      window.removeEventListener('pagehide', pagehide);
      window.removeEventListener('keydown', escape);
      document.removeEventListener('visibilitychange', hidden);
      relay.signal.removeEventListener('abort', failed);
    };
  }, [relay, source, target, demo]);
  const age = relay.lastTime === undefined ? null : Math.max(0, Math.round(now - relay.lastTime));
  const shift = (i: number) => {
    if (!demo) return;
    demo.demoShifts ^= shiftBit(i);
    demo.report(); tick(performance.now());
  };
  return <>
    <div className="row bus-path"><b>{source.name}</b><ArrowRight size={17}/><b>{target.name}</b></div>
    <div className="bus-stats">
      <div><small>Received</small><b>{relay.received}</b></div>
      <div><small>Forwarded</small><b>{relay.sent}</b></div>
      <div><small>Shift replies</small><b>{relay.replies}</b></div>
    </div>
    {age === null ? <Notice>Waiting for virtual bus input from the source. Check its USB bus setting if no reports arrive.</Notice> :
      <p className="dim">Last source packet · {age > 1000 ? (age / 1000).toFixed(1) + ' s' : age + ' ms'} ago</p>}
    <h3>Global modifiers</h3>
    <div className="row">{modifiers.map((name, i) => {
      const pressed = !!(relay.shifts & shiftBit(i));
      return demo ? <button className={'btn ' + (pressed ? 'primary' : '')} key={i} aria-pressed={pressed}
        onClick={() => shift(i)}>{name}</button> : <span key={i} className={'pill' + (pressed ? ' ok' : '')}>{name}</span>;
    })}</div>
    {demo && <p className="dim">Toggle a simulated target modifier to see it travel back to the source.</p>}
    <details><summary>Last output report</summary>
      <code className="bus-frame">{relay.lastPacket ? '58 ' + hex(relay.lastPacket) : 'Waiting for data…'}</code>
    </details>
    <p className="dim">Stop before disconnecting either controller. Check that the target inputs have returned to their expected state.</p>
    <div className="actions"><Background stop={stop}/><button className="btn primary" onClick={() => stop()}><Unlink/>Stop Z-Link</button></div>
  </>;
}
