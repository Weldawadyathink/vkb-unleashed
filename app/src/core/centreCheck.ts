import { travelOutputs } from './gladiatorCheck';
import { AxisHistory, reportedSlot } from './input';
import type { Transport } from './protocol';

export const centreDuration = 3000;
type Source = { original: Uint8Array; mask: number; transport?: Pick<Transport, 'onInput'> };
export const centreOptions = (b: Uint8Array) => travelOutputs(b).filter(a => a.centred);

// The stock base lever (sensor 4) can have the centre flag despite having
// no spring return. Use the sensor route, and allow custom wiring to opt in.
export function defaultCentres(b: Uint8Array, mini = true) {
  return centreOptions(b).reduce((mask, { i, sensor }) =>
    sensor === 3 || (!mini && (sensor === 4 || sensor === 5)) ? mask : mask | 1 << i, 0);
}

// The minimum and maximum are taken from every primary input report. In
// particular, do not use the panel's deduplicated stream to weight the mean.
export class RestSample {
  private history = new AxisHistory();
  private start = 0;
  private status?: number;
  private invalid = '';
  private outputs: ReturnType<typeof centreOptions>;

  constructor(original: Uint8Array, mask: number) {
    this.outputs = centreOptions(original).filter(a => mask & 1 << a.i);
  }

  accept(id: number, data: Uint8Array, now: number) {
    if (this.invalid || id !== 1) return;
    if (data.length < 32 || data.length > 1024) {
      this.invalid = 'Incomplete primary report. Start again.';
      return;
    }
    const slot = reportedSlot(data);
    if (slot || (data.length === 63 && data[46] === 0xa5 && slot === undefined) ||
      (this.history.count && this.status !== slot)) {
      this.invalid = 'The active profile changed. Return to the primary and start again.';
      return;
    }
    if (!this.history.count) {
      this.start = now;
      this.status = slot;
    }
    this.history.accept(data, now);
  }

  finish(hand: string) {
    const h = this.history;
    if (this.invalid) throw new Error(hand + ' · ' + this.invalid);
    if (!this.outputs.length) throw new Error(hand + ' · Choose a centred axis in the stored profile.');
    if (h.count < 2) throw new Error(hand + ' · Too few reports to measure movement at rest. Check the input monitor.');
    const axes = this.outputs.map(({ i, name, sensor, max }) => {
      const low = h.min[i], high = h.max[i], mean = h.mean[i];
      if (high > max) throw new Error(hand + ' · Axis ' + (i + 1) + ' exceeds the stored range. Check the output precision.');
      // For an odd full scale either of the two middle counts is neutral.
      const offset = mean - Math.max(Math.floor(max / 2), Math.min(Math.ceil(max / 2), mean));
      return { axis: i + 1, name, sensor: sensor + 1, scale: max, low, high, mean, offset, span: high - low };
    });
    return { reports: h.count, spanMs: Math.round(h.lastTime - this.start), axes };
  }
}

export type RestReading = ReturnType<RestSample['finish']>;
export type PairedRest = { left: RestReading; right: RestReading };

export function measureRest(left: Source, right: Source, done: (result: PairedRest) => void, fail: (message: string) => void) {
  const off: (() => void)[] = [];
  const first = new RestSample(left.original, left.mask), second = new RestSample(right.original, right.mask);
  const start = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    for (const fn of off) fn();
  }
  function attach(source: Source, sample: RestSample) {
    if (!source.transport?.onInput) throw new Error('Live input is unavailable.');
    off.push(source.transport.onInput((id, data) => {
      if (id !== 1 || closed) return;
      const now = performance.now();
      if (now - start <= centreDuration) sample.accept(id, data, now);
    }));
  }
  try {
    attach(left, first);
    attach(right, second);
    timer = setTimeout(() => {
      stop();
      let result: PairedRest;
      try { result = { left: first.finish('Left'), right: second.finish('Right') }; }
      catch (e) {
        fail(e instanceof Error ? e.message : 'Could not read both samples.');
        return;
      }
      done(result);
    }, centreDuration);
  } catch (e) {
    stop();
    fail(e instanceof Error ? e.message : 'Could not start the centre check.');
  }
  return stop;
}
