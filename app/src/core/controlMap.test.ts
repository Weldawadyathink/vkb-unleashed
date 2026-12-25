import { describe, expect, it } from 'vitest';
import { mapGroups } from './controlMap';
import { demoBlock } from './mock';
import { moduleBase } from './modules';
import { stecsControls, stecsInserts, stecsLayout } from './stecs';
import { wiring } from './wiring';
import { physicalEntry } from './schema';

function empty() {
  const b = demoBlock();
  b.fill(0, 0x330, 0x3b0);
  b.fill(255, 0x10c, 0x30c);
  return b;
}

describe('module-relative control maps', () => {
  it('keeps the base and duplicate panels distinct, truncating names at register boundaries', () => {
    const b = empty();
    b.set([0x16, 17, 13, 0, 0x32], moduleBase(0));
    b.set([0x17, 17, 13, 0, 0x35], moduleBase(1));
    b.set([0x18, 17, 16, 0, 0x28], moduleBase(2));
    const names = wiring(b, 0x2200, undefined, { verticalSEM: [1] });
    expect(names.has(1)).toBe(false);
    expect(wiring(b).has(1)).toBe(false);
    expect(names.get(9)).toMatchObject({ name: 'A1', owner: 'SEM' });
    expect(names.get(32)?.name).toBe('Landing gear up');
    expect(names.get(56)?.name).toBe('Landing gear down');
    expect(names.get(57)?.name).toBe('HDG');
    expect(names.get(72)?.name).toBe('Nav lights');
    expect(names.has(73)).toBe(false);
    expect(wiring(b, 0x200).get(6)?.owner).toBe('Base');
    const groups = mapGroups(b, b, names, 0).filter(g => g.sem);
    expect(groups.map(g => g.slot)).toEqual([0, 1]);
    expect(groups[0].lines).toHaveLength(24);
    expect(names.get(9)?.key).not.toBe(names.get(33)?.key);
    b[moduleBase(0) + 4] = 0x33;
    expect(mapGroups(b, b, names, 0).find(g => g.name === 'Overlapping modules')?.lines).toHaveLength(8);
  });

  it('selects the WWII THQ by address and preserves labels from the device', () => {
    const b = empty();
    b.set([0x1b, 17, 14, 0, 0x21], moduleBase(0));
    b.set([8, 17, 14, 0, 0x23], moduleBase(1));
    b.set([9, 17, 18, 0, 0x3f], moduleBase(2));
    const names = wiring(b, 0x2200, new Map([[1, 'Mixture']]));
    expect(names.get(1)).toMatchObject({ owner: 'THQ WWII', name: 'Mixture' });
    expect(names.get(9)?.name).toBe('Grip 6');
    expect(names.get(17)?.owner).toBe('THQ');
    expect(names.has(25)).toBe(false);
    expect(names.get(128)?.owner).toBe('STEM');
    expect(names.has(129)).toBe(false);
    b[physicalEntry(0)] = 0x80 | 63;
    const line = mapGroups(b, b, names, 1)[0].lines[0];
    expect(line.output).toBe('Button 64 · via 64');
    expect(line.search).toContain('mixture');
  });
});

describe('STECS base, handles and replaceable inserts', () => {
  it('moves grip line numbers only on controllers with an ATEM', () => {
    expect(stecsControls(0x12a).size).toBe(0);
    expect(stecsLayout(0x13e)).toBeUndefined();
    for (const id of [0x12b, 0x12d, 0x136, 0x138, 0x13a, 0x13c]) {
      expect(stecsLayout(id)?.atem).toBe(false);
      expect(stecsControls(id).get(9)?.owner).toContain('STECS');
    }
    for (const id of [0x12c, 0x12e, 0x137, 0x139, 0x13b, 0x13d]) {
      expect(stecsLayout(id)?.atem).toBe(true);
      expect(stecsControls(id).get(9)?.owner).toBe('ATEM');
      expect(stecsControls(id).get(25)?.owner).toContain('STECS');
    }
    expect(stecsControls(0x137).get(43)?.name).toBe('H1 push');
    expect(stecsControls(0x13b).get(43)?.name).toBe('H3 push');
    expect(stecsControls(0x12c).get(33)?.name).toBe('Right trigger');
    expect(stecsControls(0x12c).get(42)).toBeUndefined();
  });

  it('handles five and six module records, one-contact mini-sticks and swapped directions', () => {
    const data = new Uint8Array([0x66, 0x12, 39, 0x55, 0x33, 0x55, 0x11, 0x77, 0x55]);
    const grip = stecsInserts(data);
    expect(grip.modules).toHaveLength(6);
    expect(grip.modules.every(m => m.ok)).toBe(true);
    const map = stecsControls(0x12b, grip);
    expect(map.get(20)?.name).toBe('OTS push');
    expect(map.get(26)?.name).toBe('BRK up');
    expect(map.get(28)?.name).toBe('BRK right');
    expect(map.get(30)?.name).toBe('MB1 down');
    expect(map.get(31)?.name).toBe('MB1 up');
    expect(map.get(32)?.name).toBe('RADIO right');
    expect(map.get(36)?.name).toBe('OTS up');
    expect(map.has(40)).toBe(false);
    expect(() => stecsInserts(data.subarray(0, 8))).toThrow(/Incomplete/);
    data[0] = 0x65;
    expect(stecsInserts(data.subarray(0, 8)).modules).toHaveLength(5);
    expect(stecsControls(0x12b, stecsInserts(data)).has(20)).toBe(false);
  });

  it('leaves uncertain directions blank when a module reports inconsistent counts', () => {
    const grip = stecsInserts(new Uint8Array([0x66, 0x12, 32, 0x55, 0x31, 0x55, 0x11, 0x11, 0x11]));
    expect(grip.modules[1]).toEqual({ name: 'MB1', detected: 1, configured: 3, ok: false });
    const map = stecsControls(0x12e, grip);
    expect(map.get(42)?.name).toBe('BRK up');
    expect(map.has(46)).toBe(false);
    expect(map.get(39)?.name).toBe('RADIO push');
    expect(() => stecsInserts(new Uint8Array(9))).toThrow(/version/);
  });
});
