import { describe, expect, it } from 'vitest';
import { V20Peer } from '../../tests/v20Peer';
import { ngCalibrationSteps } from './calibration';
import { capabilities } from './metadata';
import { NgRead, type CalibrationChoice, type NgBackup } from './v20Usb';

const info = capabilities({ values: { 12: 'V20', 15: 'MD-', 19: '#0101' }, version: 0x220c });
const ignore = () => {};
const ok: NgBackup = async () => {};
async function setup(t = new V20Peer(), current = info) {
  const read = await NgRead.read(t, current, 0, ignore);
  const run = (perform: () => Promise<CalibrationChoice>, backup = ok) => read.calibrate(t, current, backup, perform, ignore);
  return { t, read, run };
}

describe('V20 full calibration', () => {
  it('locks the controller, backs up before starting and compares the result after reconnecting', async () => {
    const { t, read, run } = await setup();
    let backed = false;
    const result = await run(async () => {
      expect(backed).toBe(true);
      expect(read.calibration).toBe('pending');
      expect(t.calibration).toEqual([2]);
      await expect(read.restart(t, info, ignore)).rejects.toThrow(/another write/);
      await expect(read.backupAll(t, info, ignore)).rejects.toThrow(/another write/);
      await expect(read.compareRestart(t, info, ignore)).rejects.toThrow(/another write/);
      return 'finish';
    }, async copies => {
      expect(copies).toEqual([{ slot: 0, data: read.original }]);
      expect(t.calibration).toEqual([]);
      copies[0].data.fill(255);
      backed = true;
    });
    expect(result).toBe('finish');
    expect(t.calibration).toEqual([2, 3]);
    expect(read.calibration).toBe('finished');
    expect(read.canRestart).toBe(false);
    expect(t.writes).toEqual([]);
    await expect(run(async () => 'finish')).rejects.toThrow(/another write/);
    const checked = await read.compareRestart(t, info, ignore);
    expect(checked.comparisons[0].match).toBe(false);
    expect(checked.comparisons[0].expected).toEqual(read.original);
    expect(checked.read.original[0x346]).toBe(1);
    expect(checked.read.calibration).toBeUndefined();
  });

  it('cancels on the original handle and checks all 6144 bytes before releasing the read', async () => {
    const { t, read, run } = await setup();
    await expect(run(async () => 'cancel')).resolves.toBe('cancel');
    expect(t.calibration).toEqual([2, 0x104]);
    expect(t.reads).toEqual([0, 3072, 0, 3072, 0, 3072, 0, 3072]);
    expect(read.canRestart).toBe(true);
    expect(read.attempted || read.canCompare).toBe(false);
    await expect(run(async () => { t.records.get(0)![34]++; return 'cancel'; })).rejects.toThrow(/slot 0 changed/);
    expect(read.calibration).toBe('pending');
    expect(read.canRestart).toBe(false);
    await expect(run(async () => 'finish')).rejects.toThrow(/another write/);
  });

  it('leaves unsupported devices, wizards and multi-slot setups alone', async () => {
    for (const delta of [{ slots: 5 }, { available: 0 }, { available: 2 }, { multiDevice: true },
      { multiDevice: undefined }, { platform: 'STECS' }]) {
      const { t, run } = await setup(new V20Peer(), { ...info, ...delta });
      await expect(run(async () => 'finish')).rejects.toThrow();
      expect(t.calibration).toEqual([]);
    }
    for (const pid of [0x12b, 0x12e, 0x136, 0x13d, 0]) {
      const { t, run } = await setup();
      t.productId = pid;
      await expect(run(async () => 'finish')).rejects.toThrow();
      expect(t.calibration).toEqual([]);
    }
    const peer = new V20Peer();
    peer.records.get(0)![78 + 2] = 20;
    const { read } = await setup(peer);
    expect(read.calibrationRefusal(peer)).toMatch(/wizard/);
  });

  it('stops before starting on storage failure, unit change or drift during backup', async () => {
    const { t, read, run } = await setup();
    await expect(run(async () => 'finish', async () => { throw new Error('No space'); })).rejects.toThrow(/No space/);
    await expect(run(async () => 'finish', async () => { t.unit[5]++; })).rejects.toThrow(/different controller/);
    t.unit[5]--;
    await expect(run(async () => 'finish', async () => { t.records.get(3072)![133]++; })).rejects.toThrow(/changed/);
    expect(read.attempted).toBe(false);
    expect(t.calibration).toEqual([]);
  });

  it.each(['disconnect', 'unmount', 'failed'] as const)('never commits or restarts after %s', async mode => {
    const { t, read, run } = await setup();
    await expect(run(async () => {
      if (mode === 'disconnect') t.connected = false;
      if (mode === 'failed') throw new Error('UI error');
      return mode === 'unmount' ? 'interrupted' : 'finish';
    })).rejects.toThrow();
    expect(t.calibration).toEqual([2]);
    expect(read.attempted).toBe(true);
    expect(read.canRestart).toBe(false);
    expect(read.canCompare).toBe(true);
    expect(t.restarts).toBe(0);
  });

  it('derives physical instructions from V20 module headers, excluding virtual devices', async () => {
    const t = new V20Peer(), block = t.records.get(0)!;
    block.set([9, 64], 78 + 2);
    block.set([7, 32 + 12], 78 + 2 + 24);
    block.set([2, 32], 78 + 2 + 7 * 24);
    const { read } = await setup(t);
    const steps = ngCalibrationSteps(read.original);
    expect(steps.map(s => s.name)).toEqual(['Base and other controls', 'SCG-L · module 1', 'TRudder · module 8']);
    expect(steps[1].during).toContain('twist');
    expect(steps[2].before).toContain('pedals');
  });
});
