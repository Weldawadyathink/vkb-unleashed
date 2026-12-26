import { describe, expect, it } from 'vitest';
import { calibrate, maintenance } from '../maintenance';
import { connectDemo, sameConfig } from '../session';
import { CLASSIC_SIZE, XT_SIZE, withFixedCrc } from './block';
import { calibrationGuide, calibrationPlan, selectedSteps } from './calibration';
import { allSensors, calibrationAxes, calibrationSelection, shortFrame } from './commands';
import { demoBlock, MockStick } from './mock';
import { DEMOS, demoKeys } from './demoCatalog';
import { demoProfile } from './demoProfiles';
import { physicalAxisBase } from './schema';

function newFirmware(version = 0x2214) {
  const b = demoBlock();
  b[8] = version;
  b[9] = version >> 8;
  b[physicalAxisBase(15) + 4] = 160;
  return withFixedCrc(b);
}
const cancel = async () => 'cancel' as const;
const noop = () => {};
describe('calibration selection', () => {
  const token = new MockStick().token;
  it('limits older XT2 and every legacy format to the original 8-bit mask', () => {
    for (const b of [newFirmware(0x2213), newFirmware().slice(0, XT_SIZE), newFirmware().slice(0, CLASSIC_SIZE)]) {
      expect(calibrationAxes(b)).toBe(8);
      expect(calibrationSelection(b, token, 255)).toBeUndefined();
      expect(calibrationSelection(b, token, 0x81)).toEqual(shortFrame(token, 'axes', 0x81));
      expect(() => calibrationSelection(b, token, 256)).toThrow();
    }
  });
  it('selects a 16-bit mask only on newer XT2 and omits the mask for a full calibration', () => {
    const b = newFirmware();
    expect(allSensors(b)).toBe(65535);
    for (const mask of [1, 0xff, 0x100, 0x8041, 0xfffe]) {
      const f = calibrationSelection(b, token, mask)!;
      expect(f.length).toBe(128);
      expect([...f.slice(0, 4)]).toEqual([0xa5, 0x15, mask & 255, mask >>> 8]);
    }
    expect(calibrationSelection(b, token, 65535)).toBeUndefined();
    for (const mask of [65536, 0, -1, 9.3, NaN]) expect(() => calibrationSelection(b, token, mask)).toThrow();
  });
  it('reads the selected second-bank changes back after simulated USB restart', async () => {
    const s = await connectDemo(false, newFirmware()), t = s.transport as MockStick;
    const { stored } = await calibrate(s, { mask: 0x8000, device: 1 }, async () => 'finish', noop);
    expect(t.commands.slice(0, 2)).toEqual([{ name: 'profile', arg: 0 }, { name: 'axes', arg: 0x8000 }]);
    expect(t.calibrationMask).toBe(65535);
    expect(s.calibrationPending).toBe(false);
    expect(stored[physicalAxisBase(15) + 4]).toBe(161);
    stored[physicalAxisBase(15) + 4] = 160;
    expect(sameConfig(stored, s.original)).toBe(true);
  });
  it('stops further commands when a transfer is interrupted after setting the mask', async () => {
    const s = await connectDemo(false, newFirmware()), t = s.transport as MockStick;
    const send = t.send.bind(t);
    t.send = async packet => {
      if (packet[1] === 0x5a && packet[2] === 2) throw new Error('Disconnect');
      await send(packet);
    };
    await expect(calibrate(s, { mask: 0x100, device: 1 }, cancel, noop)).rejects.toThrow(/Disconnect/);
    await expect(maintenance(s, 'defaults', noop)).rejects.toThrow(/Calibration was interrupted/);
    expect(t.commands).toEqual([{ name: 'profile', arg: 0 }, { name: 'axes', arg: 0x100 }]);
  });
  it('leaves an unplugged session blocked without issuing finish or cancel', async () => {
    const s = await connectDemo(false, newFirmware()), t = s.transport as MockStick;
    await expect(calibrate(s, { mask: 65535, device: 1 }, async () => 'interrupted', noop)).rejects.toThrow(/USB disconnected/);
    expect(t.commands).toEqual([{ name: 'profile', arg: 0 }, { name: 'start', arg: 0 }]);
    expect(s.calibrationPending).toBe(true);
    await expect(maintenance(s, 'restart', noop)).rejects.toThrow(/Calibration was interrupted/);
  });
  it('cancels on interaction errors and verifies the saved state before releasing the lock', async () => {
    const s = await connectDemo(false, newFirmware()), t = s.transport as MockStick;
    await expect(calibrate(s, { mask: 256, device: 1 }, async () => { throw new Error('Stopped'); }, noop)).rejects.toThrow(/Stopped/);
    expect(s.calibrationPending).toBe(false);
    expect(t.commands.at(-1)).toEqual({ name: 'cancel', arg: 1 });
    expect((await calibrate(s, { mask: 65535, device: 1 }, cancel, noop)).changed).toBe(false);
    expect(t.commands.slice(-2).map(x => x.name)).toEqual(['start', 'cancel']);
  });
});
describe('model-specific steps', () => {
  it.each(demoKeys)('lists source and output bindings without changing the selection for %s', key => {
    const { stock: block } = demoProfile(key);
    const { rows, groups } = calibrationPlan(block, DEMOS[key].pid);
    expect(rows.length).toBe(calibrationAxes(block));
    expect(groups.length).toBeGreaterThan(0);
    for (const step of groups) expect(step.mask & allSensors(block)).toBe(step.mask);
    expect(groups.some(g => g.name.includes('Generic device'))).toBe(false);
  });
  it.each(['stecs', 'space'] as const)('shows physical throttle markers only for a full %s calibration', key => {
    const { stock } = demoProfile(key);
    const plan = calibrationPlan(stock, DEMOS[key].pid);
    const guide = calibrationGuide(plan, allSensors(stock));
    expect(guide.movements.slice(0, 2).map(m => m.marker)).toEqual([0, 100]);
    expect(guide.movements[2].name).toBe(key === 'stecs' ? 'Throttle grip' : 'Space grip');
    expect(guide.prepare.every(g => !g.throttle)).toBe(true);
    expect(guide.movements.slice(3)).toEqual(guide.prepare);
    expect(calibrationGuide(plan, 1).movements).toEqual(selectedSteps(plan, 1));
    expect(calibrationGuide(plan, 1).stecs).toBeUndefined();
    expect(calibrationGuide(calibrationPlan(stock), allSensors(stock)).stecs).toBeUndefined();
  });
  it('combines the two twist inputs, filters unselected steps and skips out-of-bank bindings', () => {
    const plan = calibrationPlan(demoBlock());
    expect(plan.groups[1]).toMatchObject({ name: 'SCG · module 1', mask: 0x34 });
    expect(plan.rows[2].sources).toEqual(['SCG']);
    expect(selectedSteps(plan, 0x10)).toHaveLength(1);
    expect(selectedSteps(plan, 0x10)[0].during).toContain('A1');
    const b = demoBlock();
    b[0x338] |= 8;
    expect(calibrationPlan(b).groups[1].mask).toBe(0x24);
  });
});

describe('Gladiator movement guide', () => {
  it.each(['gladiator', 'left', 'omni'] as const)('separates the base, wheel, twist and A1 for %s', key => {
    const { stock } = demoProfile(key);
    const before = stock.slice(), plan = calibrationPlan(stock, DEMOS[key].pid);
    expect(plan.gladiator?.title).toContain(key === 'gladiator' ? 'Right' : 'Left');
    expect(plan.gladiator?.omni).toBe(key === 'omni');
    expect([...plan.gladiator!.names.values()]).toEqual(['Stick X', 'Stick Y', 'Base wheel', 'Twist', 'A1 X', 'A1 Y']);
    const steps = calibrationGuide(plan, plan.full).movements;
    expect(steps.map(s => [s.name, s.mask])).toEqual([
      ['Stick X and Y', 3], ['Base wheel', 8], ['Grip twist', 4], ['A1 mini-stick', 48],
    ]);
    for (let mask = 1; mask <= 255; mask++) {
      const selected = calibrationGuide(plan, mask);
      const combined = selected.movements.reduce((bits, s) => bits | s.mask!, 0);
      expect(combined).toBe(mask & 63);
      expect(selected.prepare.map(s => s.mask)).toEqual(selected.movements.map(s => s.mask));
    }
    expect(calibrationGuide(plan, 0x20).movements[0].during).toContain('up and down');
    expect(calibrationGuide(plan, 1).movements[0].during).not.toContain('forward');
    expect(stock).toEqual(before);
  });

  it('respects the fitted A1, module roles, axis remapping and ambiguous bindings', () => {
    const b = demoBlock(), pid = 0x0200;
    const digital = calibrationPlan(b, pid, { base: 'evo', mini: false, rapid: false, thumbHat: false });
    expect(digital.gladiator?.names.has(4)).toBe(false);
    expect(calibrationGuide(digital, 48).movements.map(s => s.name)).toEqual(['Other grip sensors']);
    b[0x338] = 0xa1;
    b[0x339] = 0x81;
    expect(calibrationPlan(b, pid).gladiator?.names.get(5)).toBe('A1 X');
    expect(calibrationGuide(calibrationPlan(b, pid), 0x20).movements[0].during).toContain('left and right');
    b[0x339] = 0xa1;
    expect(calibrationPlan(b, pid).gladiator?.names.has(5)).toBe(false);
    b[0x338] = b[0x339] = 0;
    b[0x33b] = 0x65;
    const unbound = calibrationPlan(b, pid);
    expect(unbound.gladiator?.twist).toBe(0);
    expect(calibrationGuide(unbound, 0xff).movements.map(s => s.name)).not.toContain('A1 mini-stick');
    expect(unbound.gladiator?.names.has(3)).toBe(false);
    expect(calibrationPlan(b).gladiator).toBeUndefined();
    expect(calibrationPlan(b, DEMOS.gunfighter.pid).gladiator).toBeUndefined();
  });
});
