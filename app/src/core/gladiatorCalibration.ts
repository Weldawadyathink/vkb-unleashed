import type { CalibrationStep } from './calibration';
import { pairedGrip } from './gladiatorPair';
import type { GladiatorParts } from './gladiator';
import { moduleSlot, moduleSummary } from './modules';
import { inputType } from './schema';

type Sensor = { sources: string[] };

/** Only label the familiar SCG bindings. Firmware, custom wiring and layout
 * hints can disagree. The hardware mask always comes from the user's selection. */
export function gladiatorCalibration(b: Uint8Array, pid: number | undefined, rows: Sensor[], base: number, parts?: GladiatorParts) {
  if (pid === undefined) return;
  const model = pairedGrip(b, pid);
  if (!model?.mount) return;
  const grips = Array.from({ length: 8 }, (_, i) => moduleSummary(b, i))
    .filter(m => m.type === 8 || m.type === 9);
  if (grips.length !== 1) return;
  const grip = grips[0];
  if (grip.bus === 'Virtual' || grip.axes > 8) return;
  const title = (model.hand === 'right' ? 'Right' : 'Left') + ' Gladiator · Space Combat';
  const names = new Map<number, string>();
  // Base positions on the NXT and EVO. Ignore sensors owned by modules.
  if ((base & 1) && inputType(b, 0) === 'A_MaRS') names.set(0, 'Stick X');
  if ((base & 2) && inputType(b, 1) === 'A_MaRS') names.set(1, 'Stick Y');
  if ((base & 8) && inputType(b, 3) === 'Analogue') names.set(3, 'Base wheel');

  // The two MaRS channels share one twist sensor. A1's two channels can
  // be disabled separately. Recognise the roles even after a reassignment.
  const slots = Array.from({ length: grip.axes }, (_, slot) => {
    const [role, target] = moduleSlot(grip.index, slot);
    return { role: role.read(b), i: target.read(b) - 1 };
  });
  const match = (slot: number, role: number, type: string, count = 1) => {
    const s = slots[slot];
    if (!s || s.role !== role || rows[s.i]?.sources.length !== 1 || inputType(b, s.i) !== type ||
      slots.filter(other => other.role && other.i === s.i).length !== count) return 0;
    return 1 << s.i;
  };
  const twist = match(2, 4, 'V_MaRS', 2) & match(3, 5, 'V_MaRS', 2);
  const miniX = match(0, 1, 'Virtual'), miniY = match(1, 1, 'Virtual');
  if (twist) names.set(slots[2].i, 'Twist');
  if (parts?.mini !== false) {
    if (miniX) names.set(slots[0].i, 'A1 X');
    if (miniY) names.set(slots[1].i, 'A1 Y');
  }
  return { title, names, twist, miniX, miniY, grip: grip.index,
    mini: parts?.mini !== false, omni: model.mount === 'omni' };
}

type Layout = NonNullable<ReturnType<typeof gladiatorCalibration>>;

export function gladiatorSteps(layout: Layout, selected: CalibrationStep[]) {
  const steps: CalibrationStep[] = [];
  for (const group of selected) {
    if (group.module !== undefined && group.module !== layout.grip) {
      steps.push(group);
      continue;
    }
    let remaining = group.mask;
    const add = (bits: number, name: string, before: string, during: string) => {
      const mask = remaining & bits;
      if (mask) steps.push({ name, mask, before, during });
      remaining &= ~bits;
    };
    if (group.module === undefined) {
      const xy = remaining & ((layout.names.has(0) ? 1 : 0) | (layout.names.has(1) ? 2 : 0));
      if (xy) {
        const travel = xy === 3 ? 'fully left and right, then forward and back' :
          xy === 1 ? 'fully left and right' : 'fully forward and back';
        add(xy, xy === 3 ? 'Stick X and Y' : xy === 1 ? 'Stick X' : 'Stick Y',
          'Rest the stick at its centre.', 'Move the stick ' + travel + '. ' +
          (layout.omni ? 'Return spring-loaded axes to centre.' : 'Let the stick return to centre.'));
      }
      if (layout.names.has(3)) add(8, 'Base wheel', 'Locate the small analogue wheel on the base.',
        'Roll the small base wheel from one stop to the other and back. The encoder and base switches send button presses.');
    } else {
      add(layout.twist, 'Grip twist', 'Release the twist if it is unlocked.',
        'If the twist is unlocked, rotate the grip gently to both limits and let it return to centre. Leave a locked twist alone.');
      const mini = remaining & (layout.miniX | layout.miniY);
      if (mini && layout.mini) {
        const travel = mini === layout.miniX ? 'left and right' : mini === layout.miniY ? 'up and down' : 'left and right, then up and down';
        add(mini, 'A1 mini-stick', 'Switch A1 to axes if fitted and leave it centred.',
          'Move the A1 mini-stick fully ' + travel + '. Let it return to centre.');
      }
    }
    if (remaining) steps.push({ mask: remaining, name: group.module === undefined ? 'Other base sensors' : 'Other grip sensors',
      before: 'Check the bindings for these sensors before starting.',
      during: 'Move the controls bound to these sensors fully in both directions. Skip any unused inputs.' });
  }
  return steps;
}
