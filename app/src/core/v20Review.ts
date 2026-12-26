import { firmwareWord, NG_PAIR, typeId } from './block';
import { hatOverlaps, povWarnings } from './device';
import { destination, logicBase, logicOutputCount } from './logic';
import { logicGraph } from './logicGraph';
import { moduleWarnings, portWarnings } from './modules';
import { extendedKeys, lineMacro, maxMacro, outputAt } from './outputs';
import { ngAdvanced, ngCombine, ngCurve, ngLayer, ngOutput, ngVirtual } from './v20';
import { describeNgCurve, ngCurveUses } from './v20Curves';
import { radioWarnings } from './buttonGroups';
import { ngButtonWarnings, ngFunction, ngRadios } from './v20Buttons';
import { encoderPair, encoderWarnings } from './v20Encoder';
import { ngGripPlan } from './v20Grip';
import { routingPlan } from './v20Routing';
import { ngAllocation } from './v20Units';

export function ngProfileConflicts(b: Uint8Array) {
  const issues = new Set(radioWarnings(ngRadios(b)));
  const report = (name: string, list: string[]) => {
    for (const item of list) issues.add(name + ' · ' + item);
  };
  const { warnings, blockers } = ngAllocation(b);
  report('Units', [...warnings, ...blockers]);
  report('Ports', portWarnings(b));
  report('Modules', moduleWarnings(b));
  const virtual = new Map<number, string[]>();
  const register = (line: number, name: string) => {
    if (line < 1 || line > 128) return;
    const others = virtual.get(line);
    if (others) others.push(name); else virtual.set(line, [name]);
  };
  const routes = routingPlan(b);
  for (const route of routes) {
    const name = route.table + ' ' + (route.index + 1);
    report(name, route.issues);
    for (let i = 0; i < route.count; i++) register(route.first + i, name);
  }
  for (const grip of ngGripPlan(b, routes)) {
    report(grip.name, grip.issues);
    for (const line of grip.lines) if (line.active) register(line.number, grip.name);
  }
  for (const node of logicGraph(b)) {
    const name = 'Boolean ' + (node.index + 1);
    report(name, node.issues);
    const at = logicBase(node.index, b);
    if (destination(b, at) !== 1) continue;
    const count = logicOutputCount(b, node.index);
    for (let k = 0; k < count; k++) {
      const line = b[at + 3] + 1 + k;
      const other = virtual.get(line);
      if (other) issues.add(name + ' · Virtual line ' + line + ' is also used by ' + other.join(', ') + '.');
    }
  }
  for (const message of hatOverlaps(b)) issues.add(message);
  for (let i = 0; i < 4; i++) report('Hat ' + (i + 1), povWarnings(b, i));
  for (let i = 0; i < 32; i++) {
    const at = ngVirtual(i);
    const combine = ngCombine(i).read(b);
    if (combine > 8) issues.add('Input ' + (i + 1) + ' · Combine assignment ' + combine + ' is unrecognized.');
    if (b[at + 9] > 100) issues.add('Input ' + (i + 1) + ' · FA3 fixed value exceeds 100%.');
    if ((b[at + 5] & 64) && (b[at + 3] === i || b[at + 3] >= 32))
      issues.add('Input ' + (i + 1) + ' · Choose a different axis from 1 to 32 for the circular deadzone.');
  }
  for (let i = 0; i < 128; i++) {
    report('Physical ' + (i + 1), ngButtonWarnings(b, 'contact', i));
    report('Virtual ' + (i + 1), ngButtonWarnings(b, 'layer', i));
    if (!(i & 1) && encoderPair(b, i) === 'encoder') report('Encoder ' + (i + 1), encoderWarnings(b, i));
    const kind = outputAt(b, ngOutput(i));
    const line = 'Logical button ' + (i + 1) + ' · ';
    if (kind === 'key' && (b[0xb] & 12) !== 12) issues.add(line + 'Keyboard shortcuts need logical mapping and a virtual keyboard.');
    if (kind === 'key' && b[ngOutput(i)] >= 103 && !extendedKeys(b)) issues.add(line + 'Enable extended keys for F13–F24.');
    if (kind === 'macro') {
      const target = lineMacro(b, i)!;
      if (target < 0 || target >= maxMacro(b)) issues.add(line + 'This macro number exceeds the firmware range.');
    }
    if (kind === 'mouse' && !(b[0x34] & 3)) issues.add(line + 'Enable a virtual mouse.');
    if (kind === 'system' && !(b[0x17] & 1)) issues.add(line + 'Enable system controls.');
    if ((kind === 'media' || kind === 'app' || kind === 'audio') && !(b[0x17] & 2))
      issues.add(line + 'Enable multimedia controls.');
  }
  return issues;
}

/** Compare the two complete pairs so that e.g. disabling the keyboard can
 * expose an existing shortcut. Only report newly introduced problems. */
export function ngReviewIssues(original: Uint8Array, draft: Uint8Array) {
  if (original.length !== NG_PAIR || draft.length !== NG_PAIR) throw new Error('Expected two V20 pairs.');
  const old = ngProfileConflicts(original);
  const issues = [...ngProfileConflicts(draft)].filter(s => !old.has(s));
  if (firmwareWord(original) !== firmwareWord(draft) || typeId(original) !== typeId(draft))
    issues.unshift('Controller type or firmware differs between these records. Check compatibility before transferring settings.');
  if ((draft[0x34] & 3) && (draft[0x34] & 4) && ((original[0x34] ^ draft[0x34]) & 7))
    issues.unshift('Always-on mouse control can move the pointer unexpectedly.');
  if ((draft[0x17] & 1) && !(original[0x17] & 1))
    issues.unshift('System controls can sleep or power off your computer. Check the assigned buttons.');
  const first = ngCurve(0);
  if (draft.subarray(first, first + 80).some((v, i) => v !== original[first + i])) {
    const uses = ngCurveUses(draft);
    for (const [i, use] of uses.entries()) {
      if (use.assigned.filter(a => a.enabled).length <= 1 && !use.switches.length) continue;
      const at = ngCurve(i);
      if (draft.subarray(at, at + 10).some((v, j) => v !== original[at + j]))
        issues.push('Check all assignments for curve ' + (i + 1) + ' · ' + describeNgCurve(use) + '.');
    }
  }
  if (ngAdvanced.read(original) && !ngAdvanced.read(draft))
    issues.unshift('Advanced mapping was turned off. The stored virtual button functions will be bypassed.');
  else if (!ngAdvanced.read(draft)) {
    for (let i = 0; i < 128; i++) {
      const at = ngLayer(i);
      if (ngFunction(draft, 'layer', i) !== 'storage' && ngFunction(original, 'layer', i) !== 'storage' &&
          draft.subarray(at, at + 3).some((v, n) => v !== original[at + n])) {
        issues.push('Advanced mapping is off. Edits to virtual button functions will be bypassed.');
        break;
      }
    }
  }
  return issues;
}
