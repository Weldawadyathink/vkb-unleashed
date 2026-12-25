import { axisCount } from './block';
import { axisInfo } from './input';
import { moduleAxisCount, moduleSlot, moduleSummary } from './modules';
import { logicalAxisBase } from './schema';
import { boundedIndex } from './settings';

const axes = Array.from({ length: 16 }, (_, i) => i);
const switches = (type: number) => type === 13 ? ['Flaps', 'Landing gear'] : type === 18 ? ['Up / down'] : [];

/** Axis IDs are zero-based here and one-based on the module setup page. */
export function switchSetup(b: Uint8Array, index: number) {
  const m = moduleSummary(b, index), names = switches(m.type);
  if (!names.length) throw new Error('Switch setup is available for SEM and STEM modules.');
  const ports = names.map((name, i) => {
    const [role, dest] = moduleSlot(index, i);
    const axis = role.read(b) && i < m.axes ? dest.read(b) - 1 : null;
    return { name, axis, custom: (i < m.axes && role.read(b) > 1) || (axis !== null && axis >= axisCount(b)) };
  });
  const claims = new Map<number, string>();
  const owned = ports.map(p => p.axis).filter(n => n !== null);
  for (const slot of axes) {
    const info = axisInfo(b, slot);
    if (!info.enabled || (owned.includes(slot) && info.sensor === slot)) continue;
    claims.set(slot, 'Enabled');
    claims.set(info.sensor, 'Used by axis ' + (slot + 1));
  }
  for (let j = 0; j < 8; j++) {
    const other = moduleSummary(b, j);
    if (!other.type || other.type === 31) continue;
    for (let k = j === index ? names.length : 0; k < Math.min(other.axes, 8); k++) {
      const [role, dest] = moduleSlot(j, k);
      if (role.read(b)) claims.set(dest.read(b) - 1, 'Module ' + (j + 1) + ', slot ' + (k + 1));
    }
  }
  const choices = axes.slice(0, axisCount(b)).map(i => {
    const info = axisInfo(b, i);
    return { i, name: info.name, reason: claims.get(i) ?? (info.sensor !== i ? 'Routed to sensor ' + (info.sensor + 1) : '') };
  });
  const blocked = ports.some(p => p.custom) || m.axes > 8;
  return { module: m, ports, choices, blocked };
}

/** Release a switch by clearing only its role. If gear alone is an axis the record still spans two slots. */
export function planSwitches(b: Uint8Array, index: number, targets: (number | null)[], hideReleased: boolean) {
  const { ports, choices, module: m, blocked } = switchSetup(b, index);
  if (blocked) throw new Error('Custom bindings detected. Review the individual axis bindings in this module instead.');
  if (targets.length !== ports.length) throw new Error('Choose a mode for each switch.');
  const warnings = new Set<string>(), next = b.slice();
  let count = m.axes > ports.length ? m.axes : 0;
  for (let i = 0; i < ports.length; i++) {
    const target = targets[i], previous = ports[i].axis;
    if (target !== null) {
      boundedIndex(target, axisCount(b));
      if (targets.indexOf(target) !== i) throw new Error('Use a different axis for each switch.');
      if (target !== previous && choices[target].reason) throw new Error('Axis ' + (target + 1) + ' is already in use or routed to another sensor.');
      count = Math.max(count, i + 1);
    }
    if (previous === target) continue;
    if (previous !== null && !targets.includes(previous) && axisInfo(b, previous).enabled) {
      if (hideReleased && !choices[previous].reason) {
        next[logicalAxisBase(previous)] &= ~0x30;
      } else {
        warnings.add('Axis ' + (previous + 1) + ' will remain enabled. Check for other uses before disabling it.');
      }
    }
    const [role, dest] = moduleSlot(index, i);
    role.write(next, +(target !== null));
    if (target === null) continue;
    dest.write(next, target + 1);
    const at = logicalAxisBase(target);
    next[at] |= 0x30;
    if ((b[at + 2] & 15) < 8) throw new Error('Choose a precision of 8–15 bits on axis ' + (target + 1) + ' first.');
    if (target > 7) warnings.add('Axes 9–16 may need an additional virtual controller to appear in a game.');
  }
  if (ports.some((p, i) => p.axis !== targets[i])) {
    // A gear-only assignment spans a previously inactive flaps slot.
    for (let k = m.axes; k < count; k++) if (targets[k] === null) moduleSlot(index, k)[0].write(next, 0);
    // Preserve all unrelated module attributes and any additional custom slots.
    moduleAxisCount(index).write(next, count);
    for (const target of targets) {
      if (target === null) continue;
      const same = axes.find(j => j !== target && axisInfo(next, j).enabled && axisInfo(next, j).visible &&
        choices[j].name === choices[target].name);
      if (same !== undefined) warnings.add(choices[target].name + ' also appears on axis ' + (same + 1) + '. Check the usages under Axes.');
    }
  }
  return { next, warnings: [...warnings], changed: next.some((v, i) => v !== b[i]) };
}
