import { axisCount } from './block';
import { axisInfo } from './input';
import { moduleAxisCount, moduleSlot } from './modules';
import { insertContact } from './stecs';
import { extRegisters, type Control, type LayoutHints } from './wiring';

export type PanelType = 'THQ' | 'SEM' | 'FSM-GA' | 'STEM' | 'ATEM' | 'STECS throttle' | 'STECS inserts' | 'STECS Space';
export interface PanelContact {
  /** Stable schematic position. Negative refs are module axes. */
  ref: number;
  kind: 'Line' | 'Axis';
  number: number;
  name: string;
}

export interface HardwarePanel {
  id: string;
  name: string;
  type: PanelType;
  vertical: boolean;
  contacts: PanelContact[];
}

const layouts: Record<number, { type: PanelType; lines: number; axes?: string[] }> = {
  13: { type: 'SEM', lines: 24, axes: ['Flaps', 'Landing gear'] },
  14: { type: 'THQ', lines: 8, axes: ['Left lever', 'Centre lever', 'Right lever'] },
  16: { type: 'FSM-GA', lines: 24 },
  18: { type: 'STEM', lines: 24, axes: ['Gear lever'] },
};

/** An illustration is only a view of the profile. Do not invent a connection
 * from a display name, or let an overlapping register point at the wrong editor. */
export function hardwarePanels(b: Uint8Array, controls: Map<number, Control>, hints?: LayoutHints) {
  const panels: HardwarePanel[] = [];
  const modules = Array.from({ length: 8 }, (_, i) => extRegisters(b, i));
  const owners = new Uint8Array(17);
  const typeAt = new Uint8Array(17);
  for (const m of modules) if (m.type)
    for (let n = m.first; n < m.first + m.count && n < owners.length; n++) {
      owners[n]++;
      typeAt[n] = m.type;
    }
  for (const [slot, m] of modules.entries()) {
    const layout = layouts[m.type];
    if (!layout) continue;
    const contacts: PanelContact[] = [];
    for (let ref = 1; ref <= Math.min(m.count * 8, layout.lines); ref++) {
      const number = (m.first - 1) * 8 + ref;
      if (owners[Math.ceil(number / 8)] !== 1) continue;
      const contact = controls.get(number);
      if (contact?.key === 'module.' + slot + '.' + ref)
        contacts.push({ kind: 'Line', number, name: contact.name, ref });
    }
    // The destination encoded in a slot is a sensor. An axis can be routed
    // elsewhere, and several axes can listen to one sensor. Hide ambiguous jumps.
    const count = moduleAxisCount(slot).read(b);
    for (const [i, name] of (layout.axes ?? []).entries()) {
      const [role, dest] = moduleSlot(slot, i);
      if (i >= count || role.read(b) !== 1) continue;
      const sensor = dest.read(b) - 1;
      const routes = [];
      for (let j = 0; j < axisCount(b); j++) {
        const axis = axisInfo(b, j);
        if (axis.enabled && axis.sensor === sensor) routes.push(j);
      }
      if (routes.length === 1) contacts.push({ kind: 'Axis', number: routes[0] + 1, name, ref: -i - 1 });
    }
    if (contacts.length) panels.push({ id: 'slot-' + slot, type: layout.type, contacts,
      name: layout.type + ' · Slot ' + (slot + 1), vertical: m.type === 13 && !!hints?.verticalSEM?.includes(slot) });
  }
  const atem: PanelContact[] = [], fixed: PanelContact[] = [], inserts: PanelContact[] = [];
  let space = false;
  for (const [number, control] of controls) {
    const { stecsRef: ref, name, owner } = control;
    if (!ref || control.key !== 'stecs.' + number || number < 1 || number > 128) continue;
    if (owner === 'STECS Space') space = true;
    const register = Math.ceil(number / 8);
    const type = typeAt[register];
    if (owners[register] > 1) continue;
    if (owner === 'ATEM') {
      if (!type) atem.push({ kind: 'Line', number, name, ref: ref - 8 });
      continue;
    }
    // Both the space and split throttle can reserve their own button registers.
    // Never point a throttle jump into an expansion panel's address range.
    if (type && (type < 19 || type > 22)) continue;
    (ref >= insertContact(0) ? inserts : fixed).push({ kind: 'Line', number, name, ref });
  }
  if (atem.length) panels.unshift({ id: 'atem', name: 'ATEM', type: 'ATEM', contacts: atem, vertical: false });
  if (fixed.length) {
    const type = space ? 'STECS Space' : 'STECS throttle';
    panels.push({ id: 'stecs', name: type, type, contacts: fixed, vertical: false });
  }
  if (inserts.length) panels.push({ id: 'inserts', name: 'STECS inserts', type: 'STECS inserts',
    contacts: inserts.sort((a, b) => a.ref - b.ref), vertical: false });
  return panels;
}
