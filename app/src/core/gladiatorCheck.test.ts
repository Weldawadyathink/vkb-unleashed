import { expect, it } from 'vitest';
import { handReading, reach, travelOutputs } from './gladiatorCheck';
import { ReportMonitor } from './input';
import { demoBlock } from './mock';
import { wiring } from './wiring';

it('uses actual integer travel on the original enabled outputs and keeps brief extrema', () => {
  const b = demoBlock(), axes = travelOutputs(b);
  expect(axes.map(a => a.max)).toEqual([4095, 4095, 2047, 2047, 4095, 4095]);
  const m = new ReportMonitor(), data = new Uint8Array(63), view = new DataView(data.buffer);
  const travel = (n: number) => { view.setUint16(4, n, true); m.accept(1, data); };
  const twist = axes[2];
  expect(reach(twist, m.primary)).toBe('Waiting');
  travel(205); travel(1842);
  expect(reach(twist, m.primary)).toBe('Waiting');
  travel(1843);
  expect(reach(twist, m.primary)).toBe('High only');
  travel(204); travel(1024);
  expect(reach(twist, m.primary)).toBe('Both ends');
  travel(2048); travel(1024);
  expect(reach(twist, m.primary)).toBe('Check range');
  expect(reach(axes[0], m.primary)).toBe('Low only');
});

it('freezes only readings, excluding profile bytes, raw packets and free-text control names', () => {
  const b = demoBlock(), controls = wiring(b);
  const m = new ReportMonitor(), data = new Uint8Array(63);
  data[46] = 0xa5;
  for (const c of controls.values()) c.name = 'private label';
  const read = () => handReading(b, undefined, controls, m.snapshot());
  expect(read).toThrow(/primary/);
  m.accept(1, data);
  data[51] = 8; m.accept(1, data);
  data[51] = 0; m.accept(1, data);
  const captured = read();
  expect(captured.diagram).toEqual({ base: 'NXT EVO', grip: 'Premium' });
  expect(Object.keys(captured)).toEqual(['firmware', 'format', 'diagram', 'axes', 'contacts']);
  expect(captured.contacts).toContainEqual({ line: 36, control: 'rapid.fire.down', state: 'Both ways' });
  expect(JSON.stringify(captured)).not.toContain('private label');
  data[0] = 22; m.accept(1, data);
  expect(captured.axes[0].latest).toBe(0);
  expect(read().axes[0].latest).toBe(22);
  data[45] = 2; m.accept(1, data);
  expect(read).toThrow(/primary/);
});

it('does not mistake missing physical reports for inactive contacts', () => {
  const b = demoBlock(), m = new ReportMonitor();
  m.accept(1, new Uint8Array(32));
  const reading = handReading(b, undefined, wiring(b), m.snapshot());
  expect(reading.contacts).toBeNull();
  expect(reading.axes).toHaveLength(6);
});
