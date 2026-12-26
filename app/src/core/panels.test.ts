import { describe, expect, it } from 'vitest';
import { demoProfile } from './demoProfiles';
import { moduleBase, moduleSlot } from './modules';
import { hardwarePanels } from './panels';
import { logicalAxisBase } from './schema';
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
    expect(hardwarePanels(b, wiring(b, 0x12d)).map(p => p.type)).toEqual(['STEM']);
  });
});
