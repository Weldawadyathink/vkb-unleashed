import { axisCount } from './block';
import type { GladiatorParts } from './gladiator';
import { gladiatorCalibration, gladiatorSteps } from './gladiatorCalibration';
import { allSensors, calibrationAxes } from './commands';
import { axisInfo } from './input';
import { moduleSlot, moduleSummary } from './modules';
import { physicalAxisUnused } from './schema';
import { stecsLayout } from './stecs';

export type CalibrationStep = { name: string; before: string; during: string; mask: number; throttle?: boolean; module?: number };

const hints: Record<number, Omit<CalibrationStep, 'name' | 'mask'>> = {
  2: { before: 'Rest both feet off the pedals.', during: 'Press the left pedal fully, then the right. Let both return to centre.' },
  3: { before: 'Let the grip rest in its neutral position.', during: 'If a twist axis is fitted, rotate it to both limits and release.' },
  6: { before: 'Centre the stick.', during: 'Move the stick through both extremes of X and Y and let it centre.' },
  7: { before: 'Leave the folding trigger in its middle, armed position. Release the brake and centre the mini-sticks.',
    during: 'Lift the trigger to safe, return it to armed, then press and release it. Squeeze the brake fully. Sweep each mini-stick in axis mode and rotate any fitted twist axis.' },
  8: { before: 'Rest the twist and mini-stick at centre.',
    during: 'Sweep A1 through both axes if fitted. If only the hat responds, switch it to axis mode. Rotate the grip both ways if twist is fitted.' },
  11: { before: 'Let the grip rest at centre.', during: 'Exercise the fitted analogue controls, including twist if present.' },
  13: { before: 'Check which levers are set up as axes.', during: 'Move analogue flap and landing gear levers to both stops. Button-only levers do not need calibration.' },
  14: { before: 'Check the starting positions of your throttle levers.', during: 'Move each fitted lever through its full range, including independent levers.' },
  18: { before: 'Centre the up/down lever if used as an axis.', during: 'Move the up/down lever to both limits and let it return to centre.' },
  19: { before: 'Check any centre markers and release the thumb controls.', during: 'Move each throttle lever through both extremes. Sweep the analogue wheels and both mini-stick axes if fitted.' },
};

const hintsFor = (type: number) => hints[({ 4: 3, 5: 6, 9: 8, 12: 7, 20: 19, 21: 19, 22: 19, 23: 2, 26: 8, 27: 8 } as Record<number, number>)[type] ?? type];
const general = { before: 'Release spring-loaded controls to centre. Check the starting position for other levers.',
  during: 'Move each selected control slowly through its full travel in both directions, including any base throttle.' };

/** Derive suggestions from active bindings. Never use the suggestions to limit a full calibration. */
export function calibrationPlan(b: Uint8Array, pid?: number, parts?: GladiatorParts) {
  const count = calibrationAxes(b);
  const outputs = Array.from({ length: axisCount(b) }, (_, i) => ({ i, ...axisInfo(b, i) })).filter(a => a.enabled);
  const rows = Array.from({ length: count }, (_, i) => ({
    i, outputs: outputs.filter(a => a.sensor === i), sources: [] as string[], empty: physicalAxisUnused(b, i),
  }));
  const groups: CalibrationStep[] = [];
  let assigned = 0;
  for (let index = 0; index < 8; index++) {
    const m = moduleSummary(b, index);
    if (!m.type || m.type === 31 || m.bus === 'Virtual' || m.axes > 8) continue;
    let mask = 0;
    for (let slot = 0; slot < m.axes; slot++) {
      const [role, binding] = moduleSlot(index, slot);
      const i = binding.read(b) - 1;
      if (i >= count || !role.read(b) || (mask & 1 << i)) continue;
      rows[i].sources.push(m.name);
      mask |= 1 << i;
    }
    if (mask) {
      groups.push({ module: index, name: m.name + ' · module ' + (index + 1), mask, throttle: m.type >= 19 && m.type <= 22, ...(hintsFor(m.type) ?? general) });
      assigned |= mask;
    }
  }
  const base = rows.reduce((mask, r) => mask | ((!r.empty || r.outputs.length) ? 1 << r.i : 0), 0) & ~assigned;
  if (base) groups.unshift({ name: 'Base and other controls', mask: base, ...general });
  const stecs = stecsLayout(pid);
  const gladiator = stecs ? undefined : gladiatorCalibration(b, pid, rows, base, parts);
  return { rows, groups, stecs, gladiator, full: allSensors(b) };
}

/** V20 uses different axis bindings. Reuse hardware-specific movement
 * guidance without applying the standard sensor or calibration masks. */
export function ngCalibrationSteps(data: Uint8Array) {
  const all = { before: general.before, during: 'Move every fitted axis slowly to both limits, including twist, any base throttle, levers and mini-sticks.' };
  const steps = [{ name: 'Base and other controls', ...all }];
  for (let i = 0; i < 8; i++) {
    const m = moduleSummary(data, i);
    if (!m.type || m.type === 31 || m.bus === 'Virtual' || !m.axes || m.axes > 8) continue;
    steps.push({ name: m.name + ' · module ' + (i + 1), ...(hintsFor(m.type) ?? all) });
  }
  return steps;
}

export function selectedSteps(plan: ReturnType<typeof calibrationPlan>, mask: number) {
  return plan.groups.filter(g => g.mask & mask).map(g => ({ ...g, mask: g.mask & mask }));
}

type Movement = { name: string; during: string; mask?: number; marker?: 0 | 100 };

/** Marker changes are a checklist only. Module bindings and the USB selection
 * remain untouched, including on throttles with custom sensor assignments. */
export function calibrationGuide(plan: ReturnType<typeof calibrationPlan>, mask: number) {
  const groups = selectedSteps(plan, mask);
  const selected = plan.gladiator ? gladiatorSteps(plan.gladiator, groups) : groups;
  const stecs = mask === plan.full ? plan.stecs : undefined;
  const prepare = stecs ? selected.filter(g => !g.throttle) : selected;
  const movements: Movement[] = stecs ? [
    { name: 'Throttle minimum', marker: 0,
      during: 'Move each throttle lever slowly to the 0 mark. Use the markings on the base. An inverted output can run the other way.' },
    { name: 'Throttle maximum', marker: 100,
      during: 'Move each lever to the 100 mark. Check that each fitted lever reached both ends of its travel.' },
    { name: stecs.handle === 'standard' ? 'Throttle grip' : 'Space grip',
      during: (stecs.handle === 'standard'
        ? 'Turn each analogue wheel between its limits. Sweep both axes of any mini-stick in axis mode.'
        : 'Move the grip through both limits of its X and Y axes. Sweep each fitted analogue control through its full travel.') +
        ' Repeat two or three times. Release spring-loaded controls to centre.' },
    ...prepare,
  ] : selected;
  return { stecs, prepare, movements };
}
