import { actionLabel, ACTION_LIMIT, LAYERS, type BindingRow, type Route, type Sheet } from './bindings';
import { hatCount, NG_PAIR } from './block';
import { rowSends } from './chart';
import type { DcsAction } from './dcsDiff';
import { povOutput } from './device';
import { axisInfo } from './input';
import { ngOutput, outputAt } from './outputs';
import { logicalAxisBase, logicalEntry } from './schema';
import { ngAdvanced, ngAxis, ngContact, ngUsageIndex } from './v20';
import { ngFunction } from './v20Buttons';

const axes = ['X', 'Y', 'Z', 'RX', 'RY', 'RZ'];
const directions = ['U', 'UR', 'R', 'DR', 'D', 'DL', 'L', 'UL'];
const hatDirections = ['up', 'up-right', 'right', 'down-right', 'down', 'down-left', 'left', 'up-left'];

export interface DcsTarget {
  route: Route;
  axis: boolean;
  label: string;
  /** Inputs with the same number on different virtual joysticks need confirmation. */
  review: boolean;
}

export interface DcsMatch {
  action: DcsAction;
  text: string;
  targets: DcsTarget[];
  reason: string;
}

export interface DcsChoice {
  target: DcsTarget;
  text: string;
  replace?: boolean;
}

/** Read the controller's output fields, never its translated display text.
 * A physical line number alone does not identify a joystick output. */
function buttonKeys(b: Uint8Array, line: number, layer: 0 | 1 | 2) {
  const buttons = (numbers: number[]) => numbers.filter(n => n > 0 && n <= Math.min(128, b[0x1d])).map(n => 'JOY_BTN' + n);
  const hat = (n: number, dir: number) => n > 0 && n <= Math.min(b[0x1e] & 7, hatCount(b)) && dir >= 0 && !povOutput(b, n - 1)
    ? ['JOY_BTN_POV' + n + '_' + directions[dir]] : [];
  if (b.length !== NG_PAIR) {
    const out = rowSends(b, line, layer);
    if (out.hat) {
      const at = logicalEntry(out.via - 1);
      if (b[at] === 0x74 && ((b[at + 1] + 1) & 56)) return [];
      return hat(out.hat.n, hatDirections.indexOf(out.hat.dir));
    }
    return buttons(out.buttons ?? []);
  }
  const at = ngContact(line - 1);
  if (ngFunction(b, 'contact', line - 1) !== 'button') return [];
  const index = layer && !(b[at] & (1 << (layer - 1))) ? b[at + layer] : line - 1;
  if (index >= 128 || ngAdvanced.read(b) && ngFunction(b, 'layer', index) !== 'button') return [];
  const addr = ngOutput(index), type = outputAt(b, addr), extra = b[addr + 1] + 1 & 255;
  if (type === 'auto') return buttons([index + 1]);
  if (type === 'button') return buttons([(b[addr] & 127) + 1, extra]);
  if (type === 'hat' && !(extra & 56)) return hat((extra >> 6) + 1, extra & 7);
  return [];
}

function axisKeys(b: Uint8Array, index: number) {
  const ng = b.length === NG_PAIR, a = ng ? undefined : axisInfo(b, index);
  if (a ? !a.enabled || !a.visible : !(b[ngAxis(index)] & 32)) return [];
  const usage = ng ? ngUsageIndex(b, index) : b[logicalAxisBase(index) + 1] & 15;
  // DirectInput assigns its two sliders at enumeration time. Either may
  // represent a slider or dial. Do not infer their order from the profile.
  if (usage === 6 || usage === 7) return ['JOY_SLIDER1', 'JOY_SLIDER2'];
  return axes[usage] ? ['JOY_' + axes[usage]] : [];
}

export function dcsTargets(b: Uint8Array, rows: BindingRow[]) {
  const all: DcsTarget[] = [], byKey = new Map<string, DcsTarget[]>();
  const multiple = !!(b[0x1e] & 56);
  for (const row of rows) {
    const axis = row.kind === 'Axis';
    for (const route of row.routes) {
      if (route.missing) continue;
      const label = row.kind + ' ' + row.number + (route.layer ? ' · ' + LAYERS[route.layer] : '') +
        (axis || row.control === 'Line ' + row.number ? '' : ' · ' + row.control) + ' → ' + route.output;
      const target = { route, axis, label, review: multiple || !!route.layer || axis && row.number > 8 };
      all.push(target);
      // Unchanged Shift columns inherit the normal action on a binding sheet.
      if (!row.active || route.layer && row.routes[0].output === route.output) continue;
      const keys = axis ? axisKeys(b, row.number - 1) : buttonKeys(b, row.number, route.layer as 0 | 1 | 2);
      if (keys.length > 1) target.review = true;
      for (const key of new Set(keys)) {
        const targets = byKey.get(key) ?? [];
        targets.push(target);
        byKey.set(key, targets);
      }
    }
  }
  return { all, byKey, multiple };
}

export function matchDcsActions(index: ReturnType<typeof dcsTargets>, sheet: Sheet, actions: DcsAction[]) {
  const counts = new Map<DcsTarget, number>();
  // Multiple commands can share one key, including many chords. Reuse
  // target lists so a large diff doesn't multiply them by its row count.
  const lists = new Map<string, DcsTarget[]>();
  const matches: DcsMatch[] = actions.map(action => {
    const key = (action.axis ? 'a' : 'b') + action.key;
    let targets = lists.get(key);
    if (!targets) {
      targets = (index.byKey.get(action.key) ?? []).filter(t => t.axis === action.axis);
      lists.set(key, targets);
    }
    if (action.change !== 'removed') {
      for (const t of targets) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    const text = [...action.modifiers, action.name].join(' + ');
    return { action, text, targets, reason: '' };
  });
  for (const item of matches) {
    const { action, targets, text } = item, first = targets[0];
    item.reason = action.change === 'removed' ? 'Removed in DCS' :
      !first ? 'No direct match' : targets.length > 1 ? 'Several controls match' :
      action.modifiers.length ? 'Game modifier' : text.length > ACTION_LIMIT ? 'Shorten the label' :
      sheet.actions[first.route.key] ? 'Sheet already has a note' :
      counts.get(first)! > 1 ? 'Multiple game actions' :
      first.review ? 'Confirm the output' : '';
  }
  return matches;
}

export function suggestedDcs(matches: DcsMatch[]) {
  const choices = new Map<DcsMatch, DcsChoice>();
  for (const item of matches) if (!item.reason)
    choices.set(item, { target: item.targets[0], text: item.text });
  return choices;
}

export function addDcsActions(sheet: Sheet, choices: ReadonlyMap<DcsMatch, DcsChoice>): Sheet {
  const actions = { ...sheet.actions };
  const used = new Set<string>();
  for (const [{ action }, { target, text, replace }] of choices) {
    const { key, control, output, missing } = target.route;
    if (missing || action.change === 'removed' || target.axis !== action.axis)
      throw new Error('Review the selected binding and action label.');
    if (used.has(key)) throw new Error('Choose only one action for ' + target.label + '.');
    if (sheet.actions[key] && !replace) throw new Error('Confirm replacing the existing note for ' + target.label + '.');
    used.add(key);
    actions[key] = { action: actionLabel(text), control, output };
  }
  return { ...sheet, actions };
}
