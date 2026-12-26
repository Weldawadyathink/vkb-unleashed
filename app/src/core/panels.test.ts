import { describe, expect, it } from 'vitest';
import { demoProfile } from './demoProfiles';
import { gripControls } from './grip';
import { scgConfiguration, scgModule } from './scg';
import { moduleBase, moduleSlot } from './modules';
import { hardwarePanels } from './panels';
import { logicalAxisBase } from './schema';
import { insertContact, stecsInserts } from './stecs';
import { wiring } from './wiring';

describe('hardware panel layouts', () => {
  it('places the three GNX modules using registers, preserves name overrides and follows the gear switch', () => {
    const { stock: b } = demoProfile('gnx');
    const hints = { verticalSEM: [1] };
    const controls = wiring(b, 0x2234, undefined, hints, new Map([[9, 'Cabin lights']]));
    const [thq, sem, fsm] = hardwarePanels(b, controls, hints);
    expect(thq.contacts.map(c => c.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3]);
    expect(sem.vertical).toBe(true);
    expect(sem.contacts[0]).toMatchObject({ name: 'Cabin lights', number: 9, ref: 1 });
    expect(sem.contacts[21]).toMatchObject({ name: 'Landing gear up', number: 30, ref: 22 });
    expect(fsm.contacts[0]).toMatchObject({ name: 'HDG', number: 33 });
    b[moduleBase(2) + 4] = 0x3e;
    expect(hardwarePanels(b, wiring(b))[2].contacts.at(-1)?.number).toBe(128);
  });
  it('keeps duplicated module layouts apart and suppresses overlapping addresses', () => {
    const { stock: b } = demoProfile('gnx');
    b.copyWithin(moduleBase(3), moduleBase(1), moduleBase(2));
    const layout = () => hardwarePanels(b, wiring(b));
    expect(layout().map(p => p.id)).toEqual(['slot-0', 'slot-2']);
    b[moduleBase(3) + 4] = 0x38;
    expect(layout().map(p => p.id)).toEqual(['slot-0', 'slot-1', 'slot-2', 'slot-3']);
    expect(layout()[3].contacts[0].number).toBe(57);
  });
  it('only links unambiguous sensor slots and never infers a control from its label', () => {
    const { stock: b } = demoProfile('gnx');
    b[logicalAxisBase(6)] = 0x30;
    moduleSlot(0, 1)[0].write(b, 3);
    const [thq] = hardwarePanels(b, wiring(b));
    expect(thq.contacts.filter(c => c.kind === 'Axis').map(c => c.ref)).toEqual([-3]);
    expect(hardwarePanels(b, new Map())[0].contacts).toHaveLength(1);
  });
  it('resolves the STECS ATEM and STEM independently including both encoder pairs', () => {
    const { stock: b } = demoProfile('stecs');
    const [atem, stem] = hardwarePanels(b, wiring(b, 0x12e));
    expect(atem.type).toBe('ATEM');
    expect(atem.contacts.map(c => c.number)).toEqual(Array.from({ length: 13 }, (_, i) => i + 9));
    expect(stem.contacts[16]).toMatchObject({ number: 73, name: 'EN1 A' });
    expect(hardwarePanels(b, wiring(b, 0x12d)).map(p => p.type)).toEqual(['STEM', 'STECS throttle', 'STECS inserts']);
  });
  it('routes the six throttle inserts after swaps, label changes and a configuration mismatch', () => {
    const { stock: b, labels, inserts } = demoProfile('stecs');
    const fixed = hardwarePanels(b, wiring(b, 0x12e, labels));
    expect(fixed[2].contacts).toHaveLength(18);
    expect(fixed[2].contacts.find(c => c.ref === 9)?.number).toBe(25);
    expect(fixed[3].contacts).toHaveLength(5);
    const grip = () => {
      const hints = { inserts: stecsInserts(inserts!) };
      return hardwarePanels(b, wiring(b, 0x12e, labels, hints, new Map([[42, 'Reheat']])), hints)[3].contacts;
    };
    expect(grip()).toHaveLength(20);
    expect(grip().find(c => c.ref === insertContact(0, 1))).toEqual({ kind: 'Line', name: 'Reheat', ref: 101, number: 42 });
    expect(grip().find(c => c.ref === insertContact(1, 1))?.number).toBe(47);
    inserts![3] = 0x11;
    expect(grip().find(c => c.ref === insertContact(1, 1))?.number).toBe(43);
    inserts![4] = 0x53;
    expect(grip().map(c => c.ref)).toEqual([100, 105, 110, 115, 120, 125]);
    b[moduleBase(3) + 2] = 20;
    b[moduleBase(3) + 4] = 0x15;
    expect(grip().every(c => c.number < 33 || c.number > 40)).toBe(true);
  });
  it('covers both Space grips with and without the ATEM', () => {
    const { stock: b } = demoProfile('space');
    for (const pid of [0x136, 0x137, 0x13a, 0x13b]) {
      const offset = (pid % 2) * 16;
      b[moduleBase(1) + 4] = 0x32 + offset / 8;
      const panel = hardwarePanels(b, wiring(b, pid)).at(-1)!;
      expect(panel.type).toBe('STECS Space');
      expect(panel.contacts).toHaveLength(29);
      expect(panel.contacts.find(c => c.ref === (pid < 0x13a ? 27 : 33))?.number).toBe(27 + offset);
      expect(panel.contacts.find(c => c.ref === 1)?.number).toBe(1);
    }
  });
});

describe('grip positions', () => {
  it('separates the MCG lever line offsets from its physical contacts and omits conflicts', () => {
    const { stock: b } = demoProfile('gunfighter');
    const panels = () => hardwarePanels(b, wiring(b));
    expect(panels().map(p => p.contacts.length)).toEqual([21, 7]);
    const lever = () => panels()[1].contacts;
    expect(lever().map(c => c.number)).toEqual([22, 23, 25, 26, 27, 28, 33]);
    const trigger = gripControls(b, 'trigger'), brake = gripControls(b, 'brake');
    trigger.fields[1].write(b, 0);
    brake.fields[0].write(b, 28);
    brake.fields[1].write(b, 1);
    expect(lever().map(c => c.number)).toEqual([22, 23, 26, 27, 29]);
    expect(lever().at(-1)?.ref).toBe(112);
    b[moduleBase(3) + 2] = 2;
    b[moduleBase(3) + 4] = 0x14;
    expect(lever().map(c => c.number)).toEqual([22, 23]);
  });
  it('distinguishes MCG Ultimate switches, holes and two independent grip slots', () => {
    const { stock: b } = demoProfile('gunfighter');
    b[moduleBase(0) + 2] = 12;
    b[moduleBase(0) + 4] = 0x51;
    gripControls(b, 'trigger').fields[0].write(b, 45);
    const panels = () => hardwarePanels(b, wiring(b));
    const second = panels()[1];
    expect(second.type).toBe('MCG Ultimate levers');
    expect(second.contacts.map(c => c.number)).toEqual([22, 23, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 45, 46, 47, 48]);
    expect(second.contacts[0].name).toBe('MASTER MODE push');
    b[moduleBase(3) + 2] = 7;
    b[moduleBase(3) + 4] = 0x3b;
    expect(panels().map(p => p.contacts.length)).toEqual([21, 12, 21, 2]);
  });
  it('follows the optional contacts on both SCG-M grips', () => {
    const { stock: b, scg } = demoProfile('scgm');
    for (const type of [26, 27]) {
      b[moduleBase(0) + 2] = type;
      const grip = scgModule(b, 0)!;
      const layout = () => {
        const info = scgConfiguration(grip, scg!);
        return hardwarePanels(b, wiring(b, 0x200, undefined, { scg: { 0: info } }))[0];
      };
      expect(hardwarePanels(b, wiring(b, 0x200))[0].contacts).toHaveLength(22);
      scg![2] = 0xa3;
      expect(layout().contacts).toHaveLength(27);
      expect(layout().contacts.find(c => c.ref === 5)?.number).toBe(13);
      scg![2] = 0xa0;
      expect(layout().contacts).toHaveLength(23);
      expect(layout().contacts.find(c => c.ref === 26)?.number).toBe(34);
    }
  });
  it('keeps the two unnamed buttons on the KG12 and F-14 distinct and includes the THQ WWII handle', () => {
    const { stock: b } = demoProfile('f14');
    const panel = () => hardwarePanels(b, wiring(b))[0];
    expect(panel().contacts.filter(c => c.name === 'Button').map(c => c.number)).toEqual([3, 5]);
    for (const type of [3, 4]) {
      b[moduleBase(0) + 2] = type;
      expect(panel().contacts.filter(c => c.name === 'Button').map(c => c.number)).toEqual([5, 8]);
    }
    b[moduleBase(0) + 2] = 14;
    b[moduleBase(0)] = 0x1b;
    expect(hardwarePanels(b, wiring(b))[1].contacts.map(c => c.number)).toEqual([9, 10, 11, 12, 13, 14]);
  });
});
