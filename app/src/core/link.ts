import { firmwareWord } from './block';
import type { Transport } from './protocol';
import { boundedIndex } from './settings';

export const LINK_ID = 0x58;
export const LINK_BYTES = 63;
export const HEARTBEAT = 64;
export const LINK_LABELS = ['Brake', 'Precision · ACCU'];
export const SOURCE_NAMES = { pad: 'Gamepad', vkb: 'Second VKB device', key: 'Focused key', manual: 'On-screen button', off: 'Off' };
export interface LinkRoute {
  source: keyof typeof SOURCE_NAMES;
  input: number;
  target: number;
  key: string;
}
export interface LinkConfig {
  register: number;
  routes: [LinkRoute, LinkRoute];
}

export function linkDefaults(b: Uint8Array): LinkConfig {
  return {
    register: (b[0x18] & 15) || 16,
    routes: [
      { source: 'manual', target: 1, input: 1, key: 'KeyB' },
      { source: 'manual', target: 2, input: 2, key: 'KeyA' },
    ],
  };
}

export function linkLine(register: number, target: number) {
  return 8 * boundedIndex(register - 1, 16) + 1 + boundedIndex(target - 1, 8 * (17 - register));
}

/** Change the local target without moving the precision contact. */
export function routeBrake(c: LinkConfig, line: number): LinkConfig {
  const register = Math.min(c.register, 1 + (boundedIndex(line - 1, 128) >> 3));
  const first = 8 * (register - 1);
  const second = linkLine(c.register, c.routes[1].target);
  return validateLink({ register, routes: [
    { ...c.routes[0], target: line - first },
    { ...c.routes[1], target: second - first },
  ] });
}

export function validateLink(c: LinkConfig) {
  if (!c || !Number.isInteger(c.register) || !Array.isArray(c.routes) || c.routes.length !== 2) throw new Error('Invalid link settings.');
  for (const r of c.routes) {
    if (!r || typeof r.source !== 'string' || !Number.isInteger(r.input) || !Number.isInteger(r.target))
      throw new Error('Invalid link route.');
    linkLine(c.register, r.target);
    boundedIndex(r.input - 1, 128);
    if (!Object.hasOwn(SOURCE_NAMES, r.source) || typeof r.key !== 'string' || !/^[A-Za-z0-9]{1,32}$/.test(r.key))
      throw new Error('Invalid link source.');
  }
  if (c.routes[0].target === c.routes[1].target && !c.routes.some(r => r.source === 'off'))
    throw new Error('Choose distinct brake and precision targets.');
  const copy = ({ key, target, input, source }: LinkRoute) => ({ key, target, input, source });
  return { register: c.register, routes: [copy(c.routes[0]), copy(c.routes[1])] } satisfies LinkConfig;
}

export function linkUnsupported(b: Uint8Array, transport?: Transport, advertised?: boolean) {
  if (!transport) return 'Open a T-Link compatible controller first.';
  if (firmwareWord(b) < 0x2101) return 'This protocol requires firmware 2.10.1 or later.';
  if (advertised === false) return 'The controller’s USB capability string does not advertise T-Link.';
  if (!transport.sendLink || !transport.linkCapable) return 'This interface does not expose the VKB 0x58 output report.';
  return '';
}

/** T-Link Mini 0.7.8, SendData2Target, modern branch. WebHID supplies the separate report ID. */
export function linkFrame(c: LinkConfig, mask: number) {
  validateLink(c); boundedIndex(mask, 4);
  const frame = new Uint8Array(LINK_BYTES);
  frame.set([0xa5, 9, 0, 0]);
  for (let i = 0; i < 2; i++) {
    if (!(mask & 1 << i) || c.routes[i].source === 'off') continue;
    const n = linkLine(c.register, c.routes[i].target) - 1;
    frame[20 + (n >> 3)] |= 1 << (n & 7);
  }
  return frame;
}

export function checkLinkFrame(frame: Uint8Array) {
  if (frame.length !== LINK_BYTES || frame[0] !== 0xa5 || frame[1] !== 9 ||
      frame.subarray(2, 20).some(Boolean) || frame.subarray(36).some(Boolean))
    throw new Error('Invalid virtual button report.');
}

/** Only inspect requested buttons. No allocations per input packet. */
export function sourceButtons(c: LinkConfig, report: Uint8Array) {
  if (report.length < 32) throw new Error('The source sent an incomplete joystick report.');
  let mask = 0;
  for (let i = 0; i < 2; i++) {
    const route = c.routes[i], bit = route.input - 1;
    if (route.source === 'vkb' && report[16 + (bit >> 3)] & 1 << (bit & 7)) mask |= 1 << i;
  }
  return mask;
}

export function padButtons(c: LinkConfig, pad: Gamepad) {
  let mask = 0;
  for (let i = 0; i < 2; i++) {
    const route = c.routes[i];
    if (route.source !== 'pad') continue;
    const button = pad.buttons[route.input - 1];
    if (!button) throw new Error('This gamepad has only ' + pad.buttons.length + ' buttons.');
    if (button.pressed) mask |= 1 << i;
  }
  return mask;
}

/** Serialize transitions, preserve short taps, coalesce heartbeats, bound a stalled USB queue.
 * Once closed, the only permitted follow-up to a pending write is a neutral report. */
export class LinkStream {
  private readonly frames: Uint8Array[];
  private readonly queue: number[] = [];
  private sending?: Promise<void>;
  private mask = 0;
  private closed?: Promise<void>;
  private failed = false;
  sent = 0;

  constructor(c: LinkConfig, private readonly send: (frame: Uint8Array) => Promise<void>, private readonly failure: (e: Error) => void) {
    this.frames = [0, 1, 2, 3].map(mask => linkFrame(c, mask));
  }
  set(mask: number) {
    boundedIndex(mask, 4);
    if (this.closed || this.failed || mask === this.mask) return;
    if (this.queue.length >= 8) {
      this.fail(new Error('USB could not keep up with input. Link stopped.'));
      return;
    }
    this.mask = mask;
    this.queue.push(mask);
    this.flush();
  }
  heartbeat() {
    if (this.closed || this.failed || this.sending || this.queue.length) return;
    this.queue.push(this.mask);
    this.flush();
  }
  private fail(err: unknown) {
    if (this.failed) return;
    this.failed = true; this.queue.length = 0;
    this.failure(err instanceof Error ? err : new Error(String(err)));
  }
  private flush() {
    if (this.sending || this.failed || this.closed || !this.queue.length) return;
    this.sending = this.drain().catch(err => this.fail(err)).finally(() => {
      this.sending = undefined;
      this.flush();
    });
  }
  private async drain() {
    while (this.queue.length) {
      await this.send(this.frames[this.queue.shift()!]);
      this.sent++;
    }
  }
  close() {
    if (!this.closed) {
      this.queue.length = 0;
      this.closed = Promise.resolve(this.sending).then(() => this.send(this.frames[0]));
    }
    return this.closed;
  }
}
