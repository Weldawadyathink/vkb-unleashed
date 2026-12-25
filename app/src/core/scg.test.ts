import { describe, expect, it } from 'vitest';
import { inspectModule } from '../maintenance';
import { connectDemo } from '../session';
import { stickModel } from './identity';
import { demoBlock, MockStick } from './mock';
import { matchesGrip, scgConfiguration, scgModule } from './scg';
import { extDevice } from './schema';
import { wiring } from './wiring';

describe('SCG insert configuration', () => {
  it('distinguishes the two newer grip types from throttle addresses, including a flagged address', () => {
    const b = demoBlock();
    for (let i = 0; i < 4; i++) {
      b.set([16 + i, 0x91, 0x40 | (26 + i)], 0x330);
      expect(scgModule(b, 0)).toMatchObject({ slot: 0, address: 0x1110 + i, family: i < 2 ? 'SCG-M' : 'SCG-U' });
      expect(extDevice(b, 0).name).toMatch(/^SCG-[MU] [RL]$/);
      expect(stickModel(b).hand).toBe(i & 1 ? 'left' : 'right');
      b[0x332] = 19;
      expect(scgModule(b, 0)).toBeNull();
    }
    b[0x332] = 26;
    expect(scgModule(b, 0)).toBeNull();
    expect(() => scgModule(b, 8)).toThrow();
  });
  it('rejects unknown flags, missing firmware and incomplete reports', () => {
    const b = demoBlock();
    b.set([16, 17, 26], 0x330);
    const grip = scgModule(b, 0)!;
    for (const raw of [[], [1, 1, 0xa3], [0, 0, 0xa3], [255, 255, 0xa3], [2, 4, 0x80]]) {
      const data = raw.length === 3 && raw[0] !== 1 ? Uint8Array.of(...raw, 0, 0, 0, 0, 0) : Uint8Array.from(raw);
      expect(() => scgConfiguration(grip, data)).toThrow();
    }
  });
  it('decodes both replaceable controls and clears hints on a mismatched module', () => {
    const b = demoBlock();
    b.set([16, 17, 26], 0x330);
    const grip = scgModule(b, 0)!;
    for (let i = 0; i < 4; i++) {
      const info = scgConfiguration(grip, Uint8Array.of(1, 2, 0xa0 | i, 0, 0, 0, 0, 0));
      expect(info).toMatchObject({ version: 0x201, miniStick: !!(i & 2), thumbHat: !!(i & 1) });
      const controls = wiring(b, 0x200, undefined, { scg: { 0: info } });
      expect(controls.has(13)).toBe(!!(i & 2));
      expect(controls.has(34)).toBe(!(i & 2));
      expect(controls.has(29)).toBe(!!(i & 1));
      expect(controls.get(33)?.name).toBe('C1 push');
      expect(matchesGrip(grip, info)).toBe(true);
      const changed = b.slice();
      changed[0x330]++;
      expect(matchesGrip(scgModule(changed, 0), info)).toBe(false);
      expect(wiring(changed, 0x200, undefined, { scg: { 0: info } }).has(29)).toBe(false);
    }
  });
  it('keeps five raw SCG-U identifiers and the actual button count separate', () => {
    const b = demoBlock();
    b.set([19, 17, 29], 0x330);
    const result = scgConfiguration(scgModule(b, 0)!, Uint8Array.of(5, 0x13, 34, 15, 7, 0, 0x44, 0xe2));
    expect(result).toMatchObject({ version: 0x1305, buttons: 34 });
    expect(result.entries.map(e => [e.name, e.value])).toEqual([
      ['A1', '0x0F'], ['A2', '0x07'], ['A3', '0x00'], ['A4', '0x44'], ['A5', '0xE2'],
    ]);
  });
  it('requests only the bound module and does not present configuration flags as a button count', async () => {
    const s = await connectDemo(false, undefined, 'scgm'), t = s.transport as MockStick;
    const result = await inspectModule(s, 0);
    expect(result.buttons).toBeUndefined();
    expect(s.layout?.scg?.[0]).toMatchObject({ family: 'SCG-M', flags: 0xa3 });
    expect(t.commands).toEqual([{ name: 'units', arg: 0x20 }]);
    expect(t.writes).toEqual(0);
    t.receive = async () => { throw new Error('No device'); };
    await expect(inspectModule(s, 0)).rejects.toThrow();
  });
});
