import { describe, expect, it, vi } from 'vitest';
import { V20Peer } from '../../tests/v20Peer';
import { checkV20 } from '../controllerCheck';
import { capabilities } from './metadata';
import { NgRead, type NgInspection } from './v20Usb';

const idle = () => {};
const info = capabilities({ values: { 12: 'V20', 15: 'MD-', 19: '#0185' }, version: 0x220c });
const basic = { all: false, inventory: false, macros: false };
const extended = { all: true, inventory: true, macros: true };

async function setup(slot = 0, inventory = false) {
  const t = new V20Peer();
  t.records.get(0)!.set([0x04, 0x05, 0x06, 0x07]);
  t.inventory.set([7, 67, 8], 8);
  t.name = 'Confidential model';
  const read = await NgRead.read(t, info, slot, idle, inventory);
  const inspect = (options: NgInspection = extended) => checkV20(read, t, info, options, idle);
  t.reads.length = t.selected.length = 0;
  return { t, read, inspect };
}

describe('V20 controller check', () => {
  it('checks two reads and a file round trip of the selected raw pair by default', async () => {
    const { t, read, inspect } = await setup(2);
    const before = read.original;
    const report = await inspect(basic);
    expect(t.reads).toEqual([0, 9216, 0, 9216]);
    expect(t.selected).toEqual([2, 0, 2, 0]);
    expect(t.inventoryReads + t.bankReads + t.sentFrames).toBe(0);
    expect(report).toMatchObject({ format: 'V20', slot: 2, slotsRequested: 1, hardwareType: 17, productId: 512,
      usbFirmware: '2.20.C', firmware: '2.20.C', bytes: 6144, source: 'usb' });
    expect(report.results.map(row => row.step)).toEqual(['flash', 'repeat', 'profile']);
    expect(report.results.every(row => row.status === 'pass')).toBe(true);
    expect(read.original).toEqual(before);
    expect(read.attempted).toBe(false);
  });

  it('reports counts and sizes, disposes of raw reads and never primes a macro upload', async () => {
    const { t, read, inspect } = await setup(0, true);
    const off = vi.fn();
    const original = t.onInput.bind(t);
    let watching = false;
    t.onInput = listener => {
      if (watching) return original(listener);
      watching = true;
      listener(5, Uint8Array.of(222, 173, 190, 239));
      listener(5, Uint8Array.of(222, 173, 190));
      return off;
    };
    const report = await inspect();
    expect(report.results.map(row => row.step)).toEqual(['flash', 'repeat', 'inventory', 'macros', 'profile']);
    expect(report.results.every(r => r.status === 'pass')).toBe(true);
    expect(report.slotsRequested).toBe(3);
    expect(report.inputs).toEqual([{ id: 5, count: 2, minBytes: 3, maxBytes: 4 }]);
    expect(JSON.stringify(report)).not.toMatch(/Confidential|Gladiator|222,173|20,21,22,23|unit|token|productName|serial|7,67,8/);
    expect(off).toHaveBeenCalledOnce();
    expect(t.reads).toEqual([0, 3072, 0, 9216, 0, 24576, 0, 3072, 0, 9216, 0, 24576]);
    expect(t.inventoryReads).toBe(3);
    expect(t.bankReads).toBe(2);
    await expect(read.writeMacros(t, info, t.bank, t.bank, async () => {}, idle)).rejects.toThrow(/before writing/);
    expect(t.sentFrames + t.bankWrites + t.activations.length + t.restarts + t.calibration.length).toBe(0);
    expect(t.slot).toBe(0);
  });

  it.each(['identity', 'records', 'checksum', 'transfer', 'selector', 'revision', 'primary'] as const)(
    'stops on %s before optional reads and omits raw messages', async fault => {
      const { t, read } = await setup(fault === 'selector' ? 2 : 0);
      if (fault === 'identity') t.unit[0]++;
      if (fault === 'records') t.records.get(0)![25]++;
      if (fault === 'checksum') t.corrupt = true;
      if (fault === 'transfer') t.receive = async () => { throw new Error('Private USB serial abcd'); };
      if (fault === 'selector') t.refuseRestore = true;
      if (fault === 'primary') t.running = 2;
      const result = await checkV20(read, t, fault === 'revision' ? { ...info, version: 0x220d } : info,
        { ...extended, inventory: false, macros: fault !== 'selector' }, idle);
      const failed = result.results.findIndex(r => r.status === 'failed');
      expect(result.results[failed]).toMatchObject({ fault, step: fault === 'primary' ? 'macros' : 'flash' });
      expect(result.results.slice(failed + 1).every(r => r.status === 'skipped')).toBe(true);
      expect(JSON.stringify(result)).not.toMatch(/Private USB|abcd/);
      expect(t.bankReads + t.inventoryReads + t.sentFrames + t.restarts).toBe(0);
      expect(read.attempted).toBe(false);
    });

  it('stops after inventory drift and a subsequent check can flag a changing macro bank', async () => {
    const { t, read, inspect } = await setup(0, true);
    t.inventory[9]++;
    const result = await inspect();
    expect(result.results[2]).toMatchObject({ step: 'inventory', status: 'failed', fault: 'inventory' });
    expect(t.bankReads).toBe(0);
    t.inventory[9]--;
    t.bankCallback = () => { t.bank[55] ^= 1; };
    const second = await inspect();
    expect(second.results[3]).toMatchObject({ step: 'macros', status: 'failed', fault: 'mismatch' });
    expect(second.results[4].status).toBe('skipped');
    expect(read.attempted).toBe(false);
    expect(t.bankReads).toBe(2);
  });
});
