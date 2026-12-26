import { axisCount, hatCount } from './block';
import { routeWarnings } from './buttonRoutes';
import { radioWarnings } from './buttonGroups';
import { axisWarnings } from './axes';
import { fieldsForOutput, outputName, outputOf } from './outputs';
import { hatOverlaps, povWarnings } from './device';
import { detentReview, type DetentLayout } from './detents';
import { multiplierWarnings } from './encoderTable';
import { gripWarnings } from './grip';
import { moduleWarnings, portWarnings } from './modules';
import { logicalEntry, physicalAxisBase, physicalEntry, physicalFunction } from './schema';
import { extensionEntry, hasExtension, owners, physicalOf, physicalRadios, physicalSettings } from './physical';
import { miniSwitchWarnings } from './miniSwitch';
import { logicWarnings } from './logicGraph';
import { fieldDifferences } from './fieldDifferences';

/** Include existing conflicts when inspecting a complete profile. */
export function profileConflicts(b: Uint8Array, throttle?: DetentLayout) {
  const issues = [...radioWarnings(physicalRadios(b)), ...multiplierWarnings(b), ...moduleWarnings(b), ...portWarnings(b), ...axisWarnings(b), ...gripWarnings(b), ...logicWarnings(b), ...routeWarnings(b), ...miniSwitchWarnings(b), ...detentReview(b, throttle)];
  issues.push(...hatOverlaps(b));
  for (let i = 0; i < hatCount(b); i++) for (const warning of povWarnings(b, i)) issues.push('Hat ' + (i + 1) + ' · ' + warning);
  let keyboard = false, media = false, system = false, mouse = false, extended = false;
  for (let i = 0; i < 128; i++) {
    const k = outputOf(b, i);
    if (k === 'key') {
      keyboard = true;
      if (b[logicalEntry(i)] >= 103) extended = true;
    }
    if (k === 'system') system = true;
    if (k === 'mouse') mouse = true;
    if (k === 'media' || k === 'app' || k === 'audio') media = true;
  }
  if (keyboard && (b[0xb] & 12) !== 12) issues.push('Keyboard shortcuts need logical mapping and a virtual keyboard.');
  if (extended && !(b[0x10] & 128)) issues.push('A key binding uses F13–F24 but extended keys are disabled.');
  if (media && !(b[0x17] & 2)) issues.push('Media commands require the multimedia interface.');
  if (system && !(b[0x17] & 1)) issues.push('System commands require the system control interface.');
  if (mouse && !(b[0x2a] & 3)) issues.push('Mouse assignments need a virtual mouse.');
  return issues;
}

/** The write review only surfaces conflicts introduced by this draft. */
export function reviewIssues(original: Uint8Array, block: Uint8Array, throttle?: DetentLayout) {
  const old = new Set(profileConflicts(original, throttle));
  const issues = profileConflicts(block, throttle).filter(s => !old.has(s));
  if ((block[0x2a] & 3) && (block[0x2a] & 4) && original[0x2a] !== block[0x2a])
    issues.push('Always-on mouse control can move the pointer unexpectedly.');
  if ((block[0xf] ^ original[0xf]) & 0xe0 || original[0x32e] !== block[0x32e] || original[0x32f] !== block[0x32f])
    issues.push('USB identity settings changed. You may need to select the controller again and update your game bindings.');
  const recalibrated = [];
  for (let i = 0; i < axisCount(block); i++) {
    const at = physicalAxisBase(i);
    if (block.subarray(at + 4, at + 7).some((v, j) => v !== original[at + 4 + j]) ||
      ((block[at + 7] ^ original[at + 7]) & 31)) recalibrated.push(i + 1);
  }
  if (recalibrated.length) issues.push('Calibration values changed for sensors ' + recalibrated.join(', ') + '. Use gains and offsets measured on this unit.');
  return issues;
}

export function changedAssignments(original: Uint8Array, block: Uint8Array) {
  const before = owners(original), now = owners(block);
  const lines: { n: number; from: string; to: string }[] = [];
  for (let i = 0; i < 128; i++) {
    const p = physicalEntry(i), l = logicalEntry(i);
    const paired = before[i] === i && now[i] === i && i < 127 && (before[i + 1] === i || now[i + 1] === i);
    const end = p + (paired ? 4 : 2), ext = extensionEntry(i);
    const physical = before[i] !== now[i] || (now[i] === i && (
      original.subarray(p, end).some((v, k) => v !== block[p + k]) ||
      (hasExtension(block) && (original[ext] !== block[ext] || original[ext + 1] !== block[ext + 1]))));
    const logical = original[l] !== block[l] || original[l + 1] !== block[l + 1];
    if (!physical && !logical) continue;
    const sameFunction = before[i] === i && now[i] === i && physicalOf(original, i) === physicalOf(block, i);
    const fields = physical && sameFunction
      ? fieldDifferences(original, block, physicalSettings(original, i), physicalSettings(block, i)) : [];
    const outputs = logical && outputOf(original, i) === outputOf(block, i) && outputName(original, i) === outputName(block, i)
      ? fieldDifferences(original, block, fieldsForOutput(original, i), fieldsForOutput(block, i)) : [];
    const name = (b: Uint8Array, owner: number, side: 'from' | 'to') => {
      const fn = physicalFunction(b, i);
      const details = fields.length ? fields.map(c => c.label + ' ' + c[side]).join(' · ') : fn.detail;
      const job = owner === i ? [fn.kind, details].filter(Boolean).join(' · ') : 'Pair with line ' + (owner + 1);
      const output = [outputName(b, i), ...outputs.map(c => c.label + ' ' + c[side])].join(' · ');
      return [physical && job, logical && output].filter(Boolean).join(' / ');
    };
    const from = name(original, before[i], 'from'), to = name(block, now[i], 'to');
    if (from !== to) lines.push({ n: i + 1, from, to });
  }
  return lines;
}
