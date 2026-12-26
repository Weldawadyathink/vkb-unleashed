import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { V20Peer } from '../../tests/v20Peer';
import { gameSlotIssue, reviewV20Games, slotRules, watchV20Games, type V20GameRun } from '../v20Games';
import type { SlotRule } from './games';
import { storeRules } from './library';
import { capabilities } from './metadata';
import { NgRead } from './v20Usb';

const info = capabilities({ values: { 12: 'V20', 15: 'MD-', 19: '#0185' }, version: 0x220c });
const idle = () => {};
async function setup() {
  const t = new V20Peer();
  const stored = t.records.get(9216)!;
  stored[11] = 0;
  stored[419] = 43;
  const read = await NgRead.read(t, info, 0, idle);
  const run: V20GameRun = operation => operation(t, info, idle);
  const view = await reviewV20Games(read, run);
  const rules: SlotRule[] = view.slice(0, 2).reverse().map(({ slot, fingerprint }) =>
    ({ game: slot ? 'Simulator' : '', slot, enabled: true, fingerprint, automatic: true }));
  const unit = await read.gameKey();
  await storeRules(unit, rules);
  let report: (matches: string[] | null) => void = () => { throw new Error('Detection was not started.'); };
  const off = vi.fn();
  const signal = new AbortController();
  const fail = vi.fn((_e: unknown) => signal.abort());
  const pause = vi.fn(() => signal.abort());
  const status = vi.fn();
  const desktop = {
    running: vi.fn(async (_names: string[]) => ['Simulator']),
    watch: vi.fn((_names: string[], send: typeof report, _pause?: () => void) => { report = send; return off; }),
  };
  const start = () => watchV20Games(read, run, desktop, rules, signal.signal, status, fail, pause);
  return { t, read, view, rules, unit, start, status, fail, pause, off, desktop, signal, report: (names: string[] | null) => report(names) };
}

describe('V20 game rules', () => {
  it('only accepts slot rules and rejects unreviewed, protected and duplicate profiles', async () => {
    const { read, view, rules, unit, t } = await setup();
    expect(unit).toMatch(/^v20:[a-f0-9]{64}$/);
    expect(view[1].issue).toBe('');
    expect(view[2].issue).toMatch(/protected/);
    expect(gameSlotIssue(view, { ...rules[0], slot: 6 })).toMatch(/no longer/);
    expect(gameSlotIssue(view, { ...rules[0], fingerprint: 'e'.repeat(64) })).toMatch(/changed/);
    expect(() => slotRules([{ game: 'Simulator', enabled: true, automatic: false, profile: 'p', version: 1 }])).toThrow(/stored profiles/);
    t.records.get(9216)![419] = 0;
    const current = await reviewV20Games(read, op => op(t, info, idle));
    expect(current[1].issue).toMatch(/primary settings/);
    expect(t.activations).toEqual([]);
  });
  it('stops a pending match from the desktop session menu without activating another slot', async () => {
    const { t, start, report, pause, fail, off, desktop } = await setup();
    await start();
    report(['Simulator']); report(['Simulator']);
    desktop.watch.mock.calls[0][2]!();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(pause).toHaveBeenCalledOnce();
    expect(off).toHaveBeenCalledOnce();
    expect(fail).not.toHaveBeenCalled();
    expect(desktop.running).not.toHaveBeenCalled();
    expect(t.activations).toEqual([]);
  });
  it('uses stable matches, confirms again before activation and returns on exit without writing', async () => {
    const { t, start, report, status, fail, off, desktop, signal } = await setup();
    await start();
    report([]); report([]);
    report(['SIMULATOR']);
    expect(t.activations).toEqual([]);
    report(['simulator']);
    await vi.waitFor(() => expect(status).toHaveBeenCalledWith('Simulator · Active slot 2'));
    desktop.running.mockResolvedValue([]);
    report([]); report([]);
    await vi.waitFor(() => expect(status).toHaveBeenCalledWith('When games close · Active slot 0'));
    expect(desktop.running).toHaveBeenCalledTimes(2);
    signal.abort();
    expect(off).toHaveBeenCalledTimes(1);
    report(['Simulator']); report(['Simulator']);
    expect(t.activations).toEqual([0x52, 0x50]);
    expect(t.writes).toEqual([]);
    expect(fail).not.toHaveBeenCalled();
  });
  it('respects a hardware switch while waiting for the final process snapshot', async () => {
    const { t, desktop, start, report, fail, read } = await setup();
    await start();
    const listeners = new Set<Parameters<typeof t.onInput>[0]>();
    const sample = t.onInput.bind(t);
    t.onInput = fn => {
      listeners.add(fn);
      sample(fn);
      return () => { listeners.delete(fn); };
    };
    desktop.running.mockImplementationOnce(async () => {
      t.running = 7;
      listeners.forEach(fn => sample(fn));
      return ['Simulator'];
    });
    report(['Simulator']); report(['Simulator']);
    await vi.waitFor(() => expect(fail).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/profile changed/) })));
    expect(listeners.size).toBe(0);
    expect(t.activations).toEqual([]);
    expect(read.running).toBeUndefined();
  });
  it.each([0, 3072, 9216])('rechecks reviewed bytes at %i after arming and restores the selector before failure', async address => {
    const { t, start, report, desktop, fail, off } = await setup();
    await start();
    t.records.get(address)![419]++;
    report(['Simulator']); report(['Simulator']);
    await vi.waitFor(() => expect(fail).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/changed/) })));
    expect(off).toHaveBeenCalledTimes(1);
    expect(t.selected.at(-1)).toBe(0);
    expect(t.activations).toEqual([]);
    expect(t.writes).toEqual([]);
    expect(desktop.running).not.toHaveBeenCalled();
  });
  it('refuses to return to a primary edited during play', async () => {
    const { t, start, report, desktop, status, fail } = await setup();
    await start();
    report(['Simulator']); report(['Simulator']);
    await vi.waitFor(() => expect(status).toHaveBeenCalledWith('Simulator · Active slot 2'));
    t.records.get(3072)![419]++;
    desktop.running.mockResolvedValue([]);
    report([]); report([]);
    await vi.waitFor(() => expect(fail).toHaveBeenCalledTimes(1));
    expect(t.activations).toEqual([0x52]);
    expect(t.selected.at(-1)).toBe(0);
    expect(t.writes).toEqual([]);
  });
  it('re-verifies stored slots before arming and rejects profile drift', async () => {
    const { t, start, desktop } = await setup();
    t.records.get(9216)![419]++;
    await expect(start()).rejects.toThrow(/changed/);
    expect(desktop.watch).not.toHaveBeenCalled();
    expect(t.activations).toEqual([]);
  });
  it.each(['exit', 'stop', 'rules', 'while detecting', 'unplug'] as const)('cancels a stale switch on %s', async cause => {
    const { t, unit, start, report, desktop, signal, fail, off } = await setup();
    await start();
    if (cause === 'rules') await storeRules(unit, []);
    if (cause === 'while detecting') desktop.running.mockImplementationOnce(async () => {
      await storeRules(unit, []);
      return ['Simulator'];
    });
    if (cause === 'unplug') t.unit[0]++;
    if (cause === 'exit') desktop.running.mockResolvedValue([]);
    if (cause === 'stop') desktop.running.mockImplementationOnce(async () => { signal.abort(); return ['Simulator']; });
    report(['Simulator']); report(['Simulator']);
    await vi.waitFor(() => expect(off).toHaveBeenCalledTimes(1));
    if (cause === 'stop') expect(fail).not.toHaveBeenCalled();
    else expect(fail).toHaveBeenCalledTimes(1);
    expect(t.activations).toEqual([]);
  });
});
