import { withFixedCrc } from './block';
import { DEMOS, type DemoKey } from './demoCatalog';
import { detentAddresses, detentControls, ENABLED, makeActive, setType } from './detents';
import { gripControls } from './grip';
import { demoBlock } from './mock';
import { logicalAxisBase, physicalAxisBase, physicalEntry, setBits } from './schema';
import { stecsInserts } from './stecs';
import { setupReceiver, setupSource } from './zlink';
import { wiring } from './wiring';

/** Educational examples only. Never offer a demo as a factory profile or calibration file. */
export function demoProfile(key: DemoKey) {
  const { pid, id } = DEMOS[key];
  const b = demoBlock();
  const inserts = key === 'stecs' ? new Uint8Array([0x67, 0x12, 39, 0x55, 0x33, 0x55, 0x11, 0x77, 0x55]) : undefined;
  const extra = new Map<number, string>();
  if (key === 'gladiator' || key === 'left' || key === 'omni' || key === 'scgm') {
    if (key === 'omni' || key === 'left') b[0x332] = 0x49;
    if (key === 'scgm') {
      b[2] = 0xe0 + id;
      b.set([0x14, 0x22], 8);
      b.set([0x10, 0x11, 0x5a], 0x330);
      setBits(b, 0x333, 5, 3, 5);
      b[0x33c] = 0xe1;
      b.set([0x37, 6, 12, 0, 10, 0, 0, 0], logicalAxisBase(7));
      b.set([0x93, 0xc8, 100, 0x80, 160, 160, 0, 0], physicalAxisBase(7));
    }
  } else {
    // Keep the invented configurations separate from actual hardware type IDs.
    b[2] = 0xe0 + id;
    b.fill(0, 0x330, 0x3b0);
    b.fill(255, 0x10c, 0x30c);
    b.fill(0, 0x34, 0x3c);
    b.fill(0, 0x3b0, 0x4f0);
    b.fill(0, 0x20, 0x22);
    b[0x23] = 0x41;
    for (let i = 0; i < 8; i++) {
      b.set([0x80 + i, i, 12, 0, 0, 0, 0, 0], logicalAxisBase(i));
      b.set([0x9a, 0xc8, 0xc8, 8, 255, 255, 0, 0], physicalAxisBase(i));
    }
    const axis = (i: number, usage: number, centred = false, physical = i) => {
      b.set([0x30 | physical | (centred ? 128 : 0), usage, 12, centred ? 25 : 0, 10, 0, 0, 0], logicalAxisBase(i));
      b.set([0x93, 0xc8, 100, 0x80, 160, 160, 0, 0], physicalAxisBase(physical));
    };
    const part = (slot: number, type: number, low: number, first: number, count: number, axes: number[] = []) => {
      const p = 0x330 + slot * 16;
      b.set([low, 17, 64 | type, 4, first & 15], p);
      setBits(b, p + 4, 4, 5, count);
      setBits(b, p + 3, 5, 3, axes.length & 7);
      setBits(b, p + 5, 1, 1, axes.length >> 3);
      axes.forEach((n, j) => { b[p + 8 + j] = ((n - 1) << 5) | ((n - 1) & 8) | 1; });
    };
    const dial = (line: number) => b.set([0x63, line - 1, 255, 255], physicalEntry(line - 1));
    const lights = (slot: number, first: number, count: number) => {
      setBits(b, 0x335 + 16 * slot, 6, 6, count);
      setBits(b, 0x336 + 16 * slot, 4, 6, first);
    };
    if (key === 'gunfighter' || key === 'f14') {
      const pro = key === 'gunfighter';
      part(0, pro ? 7 : 11, 9, 1, pro ? 3 : 2, pro ? [3, 4, 5, 6, 8, 9, 9, 7] : [3, 4]);
      part(1, 6, 8, 1, 0, [1, 1, 2, 2]);
      b.set([4, 5, 36, 37], 0x348);
      axis(0, 0, true); axis(1, 1, true);
      if (pro) {
        setupReceiver(b, { index: 2, pid: DEMOS.gnx.pid, first: 9, registers: 2, axes: 8, trim: true });
        axis(2, 3, true); axis(3, 4, true); axis(4, 6, true); axis(5, 7, true);
        axis(6, 5, true); axis(7, 2);
        const trigger = gripControls(b, 'trigger'), brake = gripControls(b, 'brake');
        trigger.enable.write(b, 1); brake.enable.write(b, 1);
        trigger.fields[0].write(b, 25); brake.fields[0].write(b, 33);
        for (const t of trigger.fields.slice(1, 5)) t.write(b, 1);
        for (const t of [...trigger.thresholds, ...brake.thresholds]) t.write(b, 3);
        ['Safe', 'Fire 1', 'Fire 2', 'Armed'].forEach((label, i) => extra.set(i + 25, label));
        extra.set(33, 'Brake');
      } else {
        axis(2, 6); axis(3, 5, true);
        b.set([0x3a, 0, 0x3b, 0, 0x39, 0, 0x38, 0], physicalEntry(8));
      }
    }
    if (key === 'gnx') {
      setupSource(b, pid, true, true);
      part(0, 14, 0x15, 1, 1, [1, 2, 3]);
      part(1, 13, 0x16, 2, 3);
      part(2, 16, 0x17, 5, 3);
      lights(1, 10, 8); lights(2, 18, 12);
      axis(0, 0); axis(1, 1); axis(2, 2);
      for (const line of [49, 51, 53]) dial(line);
    }
    if (key === 'stecs' || key === 'space') {
      const standard = key === 'stecs';
      part(0, 20, 0x12, 1, 1, [1]);
      part(1, 19, 0x13, standard ? 4 : 2, standard ? 4 : 3, [2, 3, 4, 5, 6]);
      if (standard) { part(2, 18, 0x14, 8, 3); lights(2, 10, 1); }
      axis(0, 0); axis(1, 1); axis(2, 2); axis(3, 3); axis(4, 4, true); axis(5, 5, true);
      for (const line of standard ? [9, 29, 31, 73, 75] : [13]) dial(line);
      ENABLED.write(b, 1);
      makeActive(b, 1, 'stecs');
      const stops = detentAddresses(b, 1, 'stecs');
      for (const n of [0, 1]) {
        setType(b, stops[n], 'stecs', n, n + 1);
        detentControls(b, stops[n], 'stecs').position.write(b, n === 0 ? 12.5 : 78);
      }
    }
    if (key === 'rudder') {
      part(0, 2, 0x0a, 1, 0, [1]);
      axis(0, 0, true);
      axis(1, 1, false, 3); axis(2, 2, false, 3); axis(3, 6);
      b[logicalAxisBase(3)] &= ~32;
      b[physicalAxisBase(3)] |= 8;
      b[physicalAxisBase(3) + 3] = 0x68; // Virtual, trimmed by buttons.
      for (const i of [1, 2, 3]) b[logicalAxisBase(i) + 4] = 0;
      for (const i of [1, 2]) b.set([40 | (i === 2 ? 128 : 0), 8], logicalAxisBase(i) + 5);
      b[0x18] = 1; b[0x20] = 1;
      b.set([0x33, 0x33, 0x2a, 1], physicalEntry(0));
      extra.set(1, 'Linked brake'); extra.set(2, 'Precision');
    }
  }
  const labels = new Map<number, string>(extra);
  const controls = wiring(b, pid, undefined, { inserts: inserts && stecsInserts(inserts) });
  if (key !== 'gladiator' && key !== 'left' && key !== 'omni') for (const [line, c] of controls) labels.set(line, c.name);
  const scg = key === 'scgm' ? Uint8Array.of(0x20, 0x13, 0xa3, 0, 0, 0, 0, 0) : undefined;
  return { stock: withFixedCrc(b), inserts, labels, scg };
}
