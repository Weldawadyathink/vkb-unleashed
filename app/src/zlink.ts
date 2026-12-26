import { busInputId, busFrame, shiftFrame, shiftWord } from './core/busFrames';
import { MockStick } from './core/mock';
import { receiverIssue, sourceIssue, sourceMask } from './core/zlink';
import { withLinkSlots } from './linkSlots';
import { exclusive, preflight, type Progress, type Session } from './session';
import type { Transport } from './core/protocol';

type Endpoint = Transport & Required<Pick<Transport, 'onInput' | 'sendBus'>>;

function endpoint(session: Session): Endpoint {
  const t = session.transport;
  if (!t?.onInput || !t.linkCapable || !t.sendBus) throw new Error(session.name + ' needs the VKB 0x58 output and live input reports.');
  if ((session.source === 'demo') !== (t instanceof MockStick))
    throw new Error('Simulated input cannot be routed to hardware.');
  return t as Endpoint;
}

export function pairIssue(target: Session, source: Session) {
  if (target.source === 'file' || source.source !== target.source)
    return 'Choose two real controllers or two simulated controllers.';
  if (!target.unit || !source.unit || target.unit === source.unit || target.transport === source.transport)
    return 'Choose a different physical controller as the source.';
  try { endpoint(target); endpoint(source); }
  catch (e) { return (e as Error).message; }
  return sourceIssue(source.original, source.productId ?? 0) || receiverIssue(target.original, source.productId ?? 0);
}

/** Preserve the order of bus packets. If the receiver falls behind, fail closed instead of
 * dropping an arbitrary packet. The two USB handles have independent queues. */
class Output {
  private pending: Uint8Array[] = [];
  private writing?: Promise<void>;
  private accepting = true;
  sent = 0;

  constructor(private endpoint: Endpoint, private fail: (e: unknown) => void) {}

  put(data: Uint8Array) {
    if (!this.accepting) return;
    if (this.pending.length >= 16) {
      this.fail(new Error('The controller cannot keep up with the virtual bus.'));
      return;
    }
    this.pending.push(data);
    this.flush();
  }
  private flush() {
    if (this.writing || !this.pending.length) return;
    this.writing = this.drain().catch(this.fail).finally(() => {
      this.writing = undefined; this.flush();
    });
  }
  private async drain() {
    while (this.pending.length) {
      await this.endpoint.sendBus(this.pending.shift()!);
      this.sent++;
    }
  }
  stop(drop: boolean) {
    this.accepting = false;
    if (drop) this.pending.length = 0;
    return this.writing;
  }
}

export class BusRelay {
  private readonly fault = new AbortController();
  readonly signal = this.fault.signal;
  private readonly forward: Output;
  private readonly reverse: Output;
  private sourceOff?: () => void;
  private targetOff?: () => void;
  private closed?: Promise<void>;
  private started = false;
  private haveShifts = false;
  lastPacket?: Uint8Array;
  lastTime?: number;
  shifts = 0;
  received = 0;

  constructor(private target: Endpoint, private source: Endpoint, private pid: number, private mask: number) {
    this.forward = new Output(target, this.fail);
    this.reverse = new Output(source, this.fail);
  }

  get sent() { return this.forward.sent; }
  get replies() { return this.reverse.sent; }

  fail = (e: unknown) => {
    if (this.signal.aborted) return;
    this.forward.stop(true); this.reverse.stop(true);
    this.fault.abort(e);
  };

  start() {
    if (this.started || this.closed) throw new Error('Link already opened.');
    this.started = true;
    if (this.mask) this.targetOff = this.target.onInput((id, data) => {
      if (id !== 1 || this.signal.aborted) return;
      const word = shiftWord(data);
      if (word === undefined) return;
      const shifts = word & this.mask;
      if (this.haveShifts && shifts === this.shifts) return;
      this.haveShifts = true;
      this.shifts = shifts;
      if (this.received) this.reverse.put(shiftFrame(shifts));
    });
    this.sourceOff = this.source.onInput((id, data) => {
      if (id !== busInputId(this.pid) || this.signal.aborted) return;
      try {
        const frame = busFrame(this.pid, data);
        this.lastPacket = frame;
        this.lastTime = performance.now();
        this.received++;
        this.forward.put(frame);
        if (this.received === 1 && this.haveShifts) this.reverse.put(shiftFrame(this.shifts));
      } catch (e) { this.fail(e); }
    });
  }

  close() {
    return this.closed ??= this.shutdown();
  }

  private async shutdown() {
    this.sourceOff?.(); this.targetOff?.();
    await Promise.all([this.forward.stop(this.signal.aborted), this.reverse.stop(true)]);
    if (this.received && this.haveShifts) {
      try { await this.source.sendBus(shiftFrame(0)); }
      catch { throw new Error('Could not release global shifts. Reconnect the source and check its modifier state.'); }
    }
    if (this.signal.aborted) throw this.signal.reason;
  }
}

export function runBus(target: Session, source: Session, progress: Progress,
  active: (relay: BusRelay) => Promise<string | undefined>) {
  return exclusive(target, () => withLinkSlots(target, source, async slots => {
    const issue = pairIssue(target, source);
    if (issue) throw new Error(issue);
    // exclusive already holds the origin-wide USB transaction lock for both preflights.
    progress('Checking the target profile…');
    const checkedTarget = await preflight(target);
    slots.throwIfAborted();
    progress('Checking the source profile…');
    const checkedSource = await preflight(source);
    slots.throwIfAborted();
    checkedTarget.assertCurrent();
    checkedSource.assertCurrent();
    const relay = new BusRelay(endpoint(target), endpoint(source), source.productId!, sourceMask(source.original));
    return openRelay(relay, slots, progress, active);
  }), source);
}

export function modifierIssue(target: Session) {
  if (target.source === 'file') return 'Connect a controller to send modifiers.';
  try { endpoint(target); }
  catch (e) { return (e as Error).message; }
  if (!sourceMask(target.original)) return 'Enable Global Shift or Global SubShift in the stored profile first.';
  return '';
}

/** A modifier report is a complete state. Never clear another input when one of them releases. */
export class ModifierRelay {
  private readonly fault = new AbortController();
  readonly signal = this.fault.signal;
  private readonly output: Output;
  private closed?: Promise<void>;
  private started = false;
  private inputs = { switches: 0, keyboard: 0, external: 0 };
  local?: DesktopModifierState;
  shifts = 0;

  constructor(private target: Endpoint, readonly mask: number) {
    this.output = new Output(target, this.fail);
  }
  fail = (e: unknown) => {
    this.output.stop(true);
    this.fault.abort(e);
  };
  get sent() { return this.output.sent; }
  state(source: keyof typeof this.inputs) { return this.inputs[source]; }

  start() {
    if (this.started || this.closed) throw new Error('Link already opened.');
    this.started = true;
    this.output.put(shiftFrame(0));
  }

  update(source: keyof typeof this.inputs, word: number) {
    if (!this.started || this.closed || this.signal.aborted) return;
    this.inputs[source] = word & this.mask;
    const shifts = this.inputs.switches | this.inputs.keyboard | this.inputs.external;
    if (shifts === this.shifts) return;
    this.shifts = shifts;
    this.output.put(shiftFrame(shifts));
  }

  close() {
    return this.closed ??= this.shutdown();
  }

  private async shutdown() {
    await this.output.stop(true);
    if (this.started) {
      try { await this.target.sendBus(shiftFrame(0)); this.shifts = 0; }
      catch { throw new Error('Unable to release global modifiers. Reconnect the controller and verify its modifier state.'); }
    }
    if (this.signal.aborted) throw this.signal.reason;
  }
}

export function runModifiers(target: Session, progress: Progress,
  active: (relay: ModifierRelay) => Promise<string | undefined>, port?: number) {
  return exclusive(target, () => withLinkSlots(target, undefined, async slots => {
    const issue = modifierIssue(target);
    if (issue) throw new Error(issue);
    progress('Checking the controller profile…');
    const { assertCurrent } = await preflight(target);
    slots.throwIfAborted();
    assertCurrent();
    return openRelay(new ModifierRelay(endpoint(target), sourceMask(target.original)), slots, progress, async relay => {
      if (port === undefined) return active(relay);
      const input = typeof window !== 'undefined' && window.unleashed?.modifierInput;
      if (!input) throw new Error('Local modifier input requires the desktop app.');
      progress('Opening local modifier input…');
      const unsubscribe = await input(port, state => {
        relay.local = state;
        relay.update('external', state.word);
      });
      try { relay.signal.throwIfAborted(); return await active(relay); }
      finally { unsubscribe(); }
    });
  }));
}

async function openRelay<T extends ModifierRelay | BusRelay>(relay: T, slots: AbortSignal, progress: Progress,
  active: (relay: T) => Promise<string | undefined>) {
  const background = typeof window !== 'undefined' && window.unleashed?.linkActive;
  const stop = () => relay.fail(slots.reason);
  slots.addEventListener('abort', stop);
  try {
    if (background) await background(true, relay instanceof ModifierRelay);
    slots.throwIfAborted();
    relay.start();
    relay.signal.throwIfAborted();
    const reason = await active(relay);
    if (reason) throw new Error(reason);
  } finally {
    progress('Stopping controller link…');
    try { await relay.close(); }
    finally {
      slots.removeEventListener('abort', stop);
      if (background) await background(false);
    }
  }
}
