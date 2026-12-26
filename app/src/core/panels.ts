import { axisCount } from './block';
import { axisInfo } from './input';
import { moduleAxisCount, moduleSlot } from './modules';
import { extRegisters, type Control, type LayoutHints } from './wiring';

export type PanelType = 'THQ' | 'SEM' | 'FSM-GA' | 'STEM' | 'ATEM';
export interface PanelContact {
  /** Positive module-local contact or negative one-based module axis. */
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
  for (const m of modules) if (m.type)
    for (let n = m.first; n < m.first + m.count && n < owners.length; n++) owners[n]++;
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
  const atem: PanelContact[] = [];
  for (let number = 9; number <= 21; number++) {
    const key = controls.get(number);
    if (key?.owner === 'ATEM' && key.key === 'stecs.' + number && !owners[Math.ceil(number / 8)])
      atem.push({ kind: 'Line', number, name: key.name, ref: number - 8 });
  }
  if (atem.length) panels.unshift({ id: 'atem', name: 'ATEM', type: 'ATEM', contacts: atem, vertical: false });
  return panels;
}
