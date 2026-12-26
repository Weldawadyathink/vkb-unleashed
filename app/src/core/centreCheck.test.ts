import { afterEach, expect, it, vi } from 'vitest';
import { centreDuration, centreOptions, defaultCentres, measureRest, RestSample } from './centreCheck';
import { logicalAxisBase } from './schema';
import { demoBlock, MockStick } from './mock';

afterEach(() => vi.useRealTimers());

const reading = (v: number, slot = 0) => {
  const b = new Uint8Array(63);
  b[45] = slot;
  b[46] = 0xa5;
  new DataView(b.buffer).setUint16(0, v, true);
  return b;
};

it('defaults to spring-return sensors on each grip, following custom axis routing', () => {
  const b = demoBlock();
  expect(defaultCentres(b)).toBe(0b110111);
  expect(defaultCentres(b, false)).toBe(0b000111);
  b[logicalAxisBase(0)] = 0xb3;
  b[logicalAxisBase(3)] = 0xb0;
  b[logicalAxisBase(4)] &= ~128;
  b[logicalAxisBase(5)] &= ~16;
  expect(defaultCentres(b)).toBe(0b001110);
  expect(centreOptions(b).map(a => a.i)).toEqual([0, 1, 2, 3]);
});

it('weights identical reports, includes one-frame peaks and treats either middle count as neutral', () => {
  const r = new RestSample(demoBlock(), 1);
  r.accept(1, reading(2046), 100);
  r.accept(1, reading(2046), 101);
  r.accept(12, reading(4095), 130);
  r.accept(1, reading(2049), 3000);
  expect(r.finish('Left')).toEqual({ reports: 3, spanMs: 2900,
    axes: [{ axis: 1, name: 'X', sensor: 1, scale: 4095, mean: 2047, low: 2046, high: 2049, span: 3, offset: 0 }] });
  for (const [value, offset] of [[2040, -7], [2048, 0], [2071, 23]]) {
    const sample = new RestSample(demoBlock(), 1);
    sample.accept(1, reading(value), 200);
    sample.accept(1, reading(value), 300);
    expect(sample.finish('Left').axes[0].offset).toBe(offset);
  }
});

it('refuses a brief slot change, mixed status, a short or out-of-range report and missing data', () => {
  for (const b of [reading(15, 2), reading(0, 8), reading(1).slice(0, 32), reading(0).slice(0, 12), reading(4096)]) {
    const sample = new RestSample(demoBlock(), 1);
    sample.accept(1, reading(1), 1);
    sample.accept(1, b, 2);
    sample.accept(1, reading(1), 3);
    expect(() => sample.finish('Right')).toThrow(/Right/);
  }
  const empty = new RestSample(demoBlock(), 1);
  expect(() => empty.finish('Left')).toThrow(/Too few/);
  empty.accept(1, reading(1), 3);
  expect(() => empty.finish('Left')).toThrow(/Too few/);
  const disabled = new RestSample(demoBlock(), 0);
  expect(() => disabled.finish('Left')).toThrow(/Choose/);
});

it('collects both sticks concurrently then drops both listeners on success, failure or cancellation', () => {
  vi.useFakeTimers();
  const item = () => ({ transport: new MockStick(), original: demoBlock(), mask: 1 });
  const l = item(), r = item(), done = vi.fn(), fail = vi.fn();
  const idle = () => expect([l.transport.inputListeners, r.transport.inputListeners]).toEqual([0, 0]);
  l.transport.axes[0] = 0.25;
  const stop = measureRest(l, r, done, fail);
  vi.advanceTimersByTime(centreDuration + 500);
  expect(done).toHaveBeenCalledTimes(1);
  expect(done.mock.calls[0][0].left.axes[0].mean).toBe(1024);
  expect(done.mock.calls[0][0].right.axes[0].mean).toBe(2048);
  expect(fail).not.toHaveBeenCalled();
  idle();
  stop();
  const cancel = measureRest(l, r, done, fail);
  cancel();
  vi.runAllTimers();
  expect(done).toHaveBeenCalledTimes(1);
  idle();
  measureRest(l, { ...r, transport: undefined }, done, fail);
  expect(fail).toHaveBeenCalledWith('Live input is unavailable.');
  idle();
  measureRest(l, r, done, fail);
  l.transport.activeSlot = 1;
  l.transport.report();
  l.transport.activeSlot = 0;
  vi.advanceTimersByTime(centreDuration);
  expect(fail).toHaveBeenLastCalledWith(expect.stringMatching(/Left.*profile changed/));
  expect(done).toHaveBeenCalledTimes(1);
  idle();
});
