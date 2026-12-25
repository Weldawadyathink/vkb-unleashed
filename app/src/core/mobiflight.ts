import { axisCount } from './block';
import { rowSends, shiftsInUse } from './chart';
import { throttleFamily } from './detents';
import { axisInfo } from './input';
import { owners, physicalOf } from './physical';
import { extDevice, logicalAxisBase } from './schema';
import type { Control } from './wiring';

export interface MFInput { Id: number; Type: 'Button' | 'Axis'; Label: string }
export interface MFOutput { Id: string; Byte: number; Bit: number; Label: string }
export type InputRow = MFInput & { enabled: boolean };
export type Channel = 'RGB' | 'Blue / red' | 'Green / red' | 'Single';
export type Indicator = { number: number; channel: Channel; label: string; enabled: boolean };
export type Dial = { number: number; decrease: string; increase: string; enabled: boolean };
export const CHANNELS: Record<Channel, string[]> = {
  RGB: ['Red', 'Green', 'Blue'], 'Blue / red': ['Blue', 'Red'], 'Green / red': ['Green', 'Red'], Single: [''],
};

export interface Definition {
  name: string;
  pid: string;
  inputs: InputRow[];
  encoders: Dial[];
  leds: Indicator[];
}

const sem = ['A1', 'A2', 'B1', 'B2', 'B3', 'GearL', 'GearC', 'GearR'];
const fsm = ['HDG', 'TRK', 'NAV', 'APR', 'ALT', 'LVL', 'VNAV', 'IAS', 'AP', 'FD', 'YD', 'VS'];

// Use the module's address range, including offsets assigned by auto-config.
// Defaults may be edited for custom hardware, additional bases and repeated modules.
function indicators(b: Uint8Array, pid?: number) {
  const lights = new Map<number, Indicator>();
  const led = (number: number, label: string, channel: Channel = 'RGB') => {
    if (!lights.has(number)) lights.set(number, { number, label, channel, enabled: true });
  };
  const modules = Array.from({ length: 8 }, (_, i) => extDevice(b, i)).filter(d => d.type);
  const throttle = throttleFamily(pid) === 'stecs' || modules.some(d => d.type === 19 || d.type === 20);
  led(0, throttle ? 'On' : 'Sys', 'Blue / red');
  if (throttle) ['Frame', 'DNT', 'Lock'].forEach((name, i) => led(i + 1, name));
  else if (modules.some(d => [5, 6].includes(d.type))) {
    for (let i = 1; i <= 3; i++) led(i, 'BB LED' + i);
  }
  for (const d of modules) {
    for (let i = 0; i < d.leds; i++) {
      const n = d.firstLed + i;
      if ([8, 9, 12].includes(d.type) && i < 2)
        led(n, (d.type === 12 ? 'MCGU' : 'SCG') + (i ? ' Round' : ' Oval'), i && d.type !== 12 ? 'Single' : 'RGB');
      else if (d.type === 13 && sem[i]) led(n, 'SEM ' + sem[i], 'Green / red');
      else if (d.type === 16 && fsm[i]) led(n, 'FSMGA ' + fsm[i], 'Green / red');
      else if (d.type === 18 && !i) led(n, 'STEM On', 'Blue / red');
      else led(n, 'LED ' + n);
    }
  }
  const used = new Set<string>();
  return [...lights.values()].sort((a, b) => a.number - b.number).map(l => {
    if (used.has(l.label)) l.label += ' ' + l.number;
    used.add(l.label);
    return l;
  });
}

export function newDial(number: number, enabled = true): Dial {
  const label = 'Encoder ' + (number + 1);
  return { number, enabled, decrease: label + ' −', increase: label + ' +' };
}

export function suggestDefinition(b: Uint8Array, controls: Map<number, Control>, name: string, pid?: number): Definition {
  const count = Math.min(b[0x1d], 128), names = new Map<number, Set<string>>();
  const { shift1, shift2 } = shiftsInUse(b);
  const pairs = owners(b);
  const encoders: Dial[] = [];
  for (let i = 0; i < 128; i++) {
    const control = controls.get(i + 1);
    if (i === pairs[i] && i < 127 && physicalOf(b, i) === 'encoder' && encoders.length < 30)
      encoders.push(newDial(encoders.length, false));
    if (!control) continue;
    const normal = rowSends(b, i + 1);
    for (const layer of [0, 1, 2] as const) {
      if (layer === 1 && !shift1 || layer === 2 && !shift2) continue;
      const out = layer ? rowSends(b, i + 1, layer) : normal;
      for (const button of out.buttons ?? []) {
        if (layer && normal.buttons?.includes(button)) continue;
        const labels = names.get(button) ?? new Set<string>();
        labels.add(control.name + (layer ? ' · Shift ' + layer : ''));
        names.set(button, labels);
      }
    }
  }
  const inputs = Array.from({ length: count }, (_, i): InputRow => {
    const labels = names.get(i + 1);
    return { Id: i + 1, Type: 'Button', Label: labels ? [...labels].join(' / ') : 'Button ' + (i + 1), enabled: !!labels };
  });
  // Connector maps the HID Generic Desktop usage, not the slot number.
  const usages = new Set<number>();
  for (let i = 0; i < axisCount(b); i++) {
    const a = axisInfo(b, i), id = 0x30 + (b[logicalAxisBase(i) + 1] & 15);
    if (!a.enabled || !a.visible || id > 55 || usages.has(id)) continue;
    usages.add(id);
    inputs.push({ Id: id, Type: 'Axis', Label: a.name, enabled: true });
  }
  return { name, pid: pid ? pid.toString(16).padStart(4, '0').toUpperCase() : '', inputs, encoders, leds: indicators(b, pid) };
}

function clean(s: string, field: string) {
  const v = s.trim();
  if (!v || /[\u0000-\u001f\u007f-\u009f]/.test(v)) throw new Error('Enter a valid ' + field + '.');
  return v;
}

function unique(n: number, min: number, max: number, group: string, seen: Set<number>) {
  if (!Number.isInteger(n) || n < min || n > max || seen.has(n))
    throw new Error('Check ' + group + ' numbers. Each must be unique and between ' + min + ' and ' + max + '.');
  seen.add(n);
}

export function exportDefinition(d: Definition) {
  const InstanceName = clean(d.name, 'USB product name');
  const pid = d.pid.trim().replace(/^0x/i, '');
  if (!/^[\da-f]{4}$/i.test(pid) || pid === '0000') throw new Error('Enter the four-digit hexadecimal USB product ID from the controller.');
  const Inputs: MFInput[] = [], Outputs: MFOutput[] = [];
  const axes = new Set<number>(), buttons = new Set<number>(), dials = new Set<number>(), leds = new Set<number>();
  const labels = new Set<string>(), ids = new Set<string>();
  for (const { enabled, Id, Type, Label } of d.inputs) {
    if (!enabled) continue;
    if (Type === 'Axis') unique(Id, 48, 55, 'axis', axes);
    else unique(Id, 1, 128, 'button', buttons);
    Inputs.push({ Type, Id, Label: clean(Label, Type.toLowerCase() + ' label') });
  }
  for (const dial of d.encoders) {
    if (!dial.enabled) continue;
    unique(dial.number, 0, 29, 'encoder', dials);
    const id = 1000 + 10 * dial.number;
    Inputs.push({ Type: 'Button', Id: id, Label: clean(dial.decrease, 'decrease label') },
      { Type: 'Button', Id: id + 5, Label: clean(dial.increase, 'increase label') });
  }
  for (const led of d.leds) {
    if (!led.enabled) continue;
    unique(led.number, 0, 127, 'LED', leds);
    const label = clean(led.label, 'LED label');
    CHANNELS[led.channel].forEach((color, Bit) => {
      const Label = label + (color ? ' - ' + color : '');
      const Id = label.replace(/\s+/g, '.') + (color ? '.' + color : '');
      if (labels.has(Label) || ids.has(Id)) throw new Error('Give each LED a distinct name. Duplicate output “' + Label + '”.');
      labels.add(Label); ids.add(Id);
      Outputs.push({ Id, Label, Bit, Byte: led.number });
    });
  }
  if (!Inputs.length && !Outputs.length) throw new Error('Select at least one input or output.');
  return { $schema: './mfjoystick.schema.json', InstanceName, VendorId: '0x231D', ProductId: '0x' + pid.toUpperCase(), Inputs, Outputs };
}
