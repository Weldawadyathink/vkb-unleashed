import { describe, expect, it } from 'vitest';
import { inspectModule } from '../maintenance';
import { connectDemo, readDevice, sameConfig } from '../session';
import { readMetadata } from '../usbMetadata';
import { axisWarnings } from './axes';
import { blockCrcOk, cfgEncrypt, loadBlockFile } from './block';
import { chartFits } from './chart';
import { sendShort } from './commands';
import { DEMOS, demoKey, demoKeys } from './demoCatalog';
import { demoProfile } from './demoProfiles';
import { detentReview, throttleFamily } from './detents';
import { gripWarnings } from './grip';
import { parseInput } from './input';
import { linkDefaults, linkFrame } from './link';
import { MockStick } from './mock';
import { moduleWarnings, portWarnings } from './modules';
import { wiring } from './wiring';

describe('selectable device simulations', () => {
  it('gives every controller an independent identity and a consistent profile', async () => {
    const units = new Set<string>();
    for (const key of demoKeys) {
      const s = await connectDemo(false, undefined, key);
      const b = s.original, t = s.transport as MockStick;
      expect(s.name).toBe(DEMOS[key].name);
      expect(s.productId).toBe(DEMOS[key].pid);
      expect(s.unit).toBeTruthy();
      units.add(s.unit!);
      expect(blockCrcOk(b)).toBe(true);
      expect(loadBlockFile(cfgEncrypt(b))).toEqual(b);
      expect(sameConfig(t.slots.get(2)!, b)).toBe(false);
      expect([...moduleWarnings(b), ...portWarnings(b), ...axisWarnings(b), ...gripWarnings(b),
        ...detentReview(b, throttleFamily(s.productId))], key).toEqual([]);
      expect(chartFits(wiring(b, s.productId))).toBe(['gladiator', 'left', 'omni'].includes(key));
      await readMetadata(s, 'labels');
      expect(s.labels?.size).toBeGreaterThan(0);
    }
    expect(units.size).toBe(demoKeys.length);
    expect(demoKey('__proto__')).toBe('gladiator');
  });

  it('restores the same simulated controller after resetting an edited profile', async () => {
    for (const key of demoKeys) {
      const { stock } = demoProfile(key);
      const alternate = stock.slice();
      alternate[0x20c] = 25;
      const t = new MockStick({ model: key, stock, block: alternate, restartMs: 0 });
      const { token, unit } = await readDevice(t);
      await sendShort(t, token, 'defaults');
      expect((await readDevice(t, unit)).block).toEqual(stock);
    }
  });

  it('discovers the sixth STECS module from the feature response without issuing a write', async () => {
    const s = await connectDemo(false, undefined, 'stecs');
    const t = s.transport as MockStick;
    const result = await inspectModule(s, 1);
    expect(t.commands.at(-1)).toEqual({ name: 'units', arg: 0x21 });
    expect(result.bytes).toHaveLength(9);
    expect(s.layout?.inserts?.modules[5]).toMatchObject({ name: 'OTS', ok: true });
    expect(wiring(s.original, s.productId, s.labels, s.layout).get(55)?.name).toBe('OTS right');
    expect(t.writes).toBe(0);
  });

  it('routes virtual brakes in the pedal simulator and releases both sides', async () => {
    const s = await connectDemo(false, undefined, 'rudder'), t = s.transport as MockStick;
    const axes = new Array<number>();
    const unsubscribe = t.onInput((id, bytes) => {
      if (id === 1) axes.splice(0, 8, ...parseInput(bytes, 0).axes);
    });
    try {
      expect(axes.slice(1, 4)).toEqual([0, 0, 0]);
      await t.sendLink(linkFrame(linkDefaults(s.original), 1));
      expect(axes.slice(1, 4)).toEqual([4095, 4095, 4095]);
      t.axes[0] = 1; t.report();
      expect(axes.slice(1, 4)).toEqual([0, 4095, 4095]);
      t.axes[0] = 0; t.report();
      expect(axes.slice(1, 4)).toEqual([4095, 0, 4095]);
      await t.sendLink(linkFrame(linkDefaults(s.original), 0));
      expect(axes.slice(1, 4)).toEqual([0, 0, 0]);
    } finally { unsubscribe(); }
  });
});
