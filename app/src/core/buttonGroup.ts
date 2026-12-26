import { isProfileSize, writeRefusal } from './block';
import { extensionEntry, hasExtension, owners, physicalOf } from './physical';
import { LINES, logicalEntry, physicalEntry, physicalFunction, setLogical } from './schema';
import { boundedIndex } from './settings';

export const layerNames = { logical: 'Logical outputs', physical: 'Physical functions', both: 'Physical and logical' };
export type Layer = keyof typeof layerNames;
export const operations = {
  number: 'Number buttons in order', copy: 'Copy', move: 'Move', swap: 'Swap',
  fill: 'Repeat an output', auto: 'Use automatic outputs', disable: 'Disable', restore: 'Restore original',
};
export type Operation = keyof typeof operations;
export const logicalOnly = (op: Operation) => op === 'number' || op === 'auto' || op === 'fill';
export const relocates = (op: Operation) => op === 'copy' || op === 'swap' || op === 'move';
export interface GroupEdit {
  op: Operation;
  layer: Layer;
  /** All line numbers here are zero-based, including the inclusive end. Joystick buttons start at one. */
  first: number;
  last: number;
  target: number;
  button: number;
}

function checkBounds(first: number, last: number) {
  boundedIndex(first, LINES);
  if (!Number.isInteger(last) || last >= LINES) throw new RangeError('The range extends past line 128.');
  if (last < first) throw new RangeError('The last line must be at or after the first.');
}

export function checkPairs(b: Uint8Array, first: number, last: number, moveBy = 0) {
  const owner = owners(b);
  if (owner[first] !== first) throw new Error('Include line ' + first + ' to keep the two-line record intact.');
  if (owner[last] === last && physicalFunction(b, last).wide)
    throw new Error('The two-line record beginning at line ' + (last + 1) + ' needs the following line.');
  for (let i = first; i <= last; i++) {
    if (owner[i] !== i) continue;
    if (physicalOf(b, i) === 'inline' && ((i + moveBy) & 7) === 7)
      throw new Error('A Classic Boolean pair must fit in the same eight-line register.');
    if (physicalOf(b, i) === 'encoder' && ((i + moveBy) & 1))
      throw new Error('An encoder must start on an odd-numbered line. Change the destination.');
  }
}

/** After a physical range is copied, a plain button's own-line Shift
 * references move with it. Explicit references, sentinel 7F and second
 * halves of two-line functions must keep their original bytes. */
export function relocatePlainShifts(out: Uint8Array, first: number, target: number, count: number) {
  if (first === target) return;
  const owner = owners(out);
  for (let n = 0; n < count; n++) {
    const from = first + n, to = target + n, base = physicalEntry(to);
    if (from === 127 || owner[to] !== to || !(out[base] & 128)) continue;
    for (let at = base; at <= base + 1; at++)
      if ((out[at] & 127) === from) out[at] = (out[at] & 128) | to;
  }
}

export function numberOutputs(b: Uint8Array, lines: readonly number[], firstButton: number) {
  if (!isProfileSize(b.length)) throw new Error('Unknown profile size.');
  if (!Number.isInteger(firstButton) || firstButton < 1 || firstButton > LINES) throw new Error('Choose button 1–128.');
  if (!lines.length) throw new Error('Choose at least one line.');
  if (new Set(lines).size !== lines.length) throw new Error('A line can only appear once in this sequence.');
  if (firstButton + lines.length - 1 > LINES) throw new Error('Numbering would exceed button 128.');
  const out = b.slice();
  for (const [i, line] of lines.entries()) {
    const number = firstButton + i;
    if (number === LINES && line !== LINES - 1) throw new Error('Button 128 requires Auto on line 128.');
    setLogical(out, line, number === LINES ? 'auto' : 'button', number);
  }
  return out;
}

/** Build an independent candidate. A failing check cannot leave half a move in the editor. */
export function editLines(b: Uint8Array, original: Uint8Array, edit: GroupEdit) {
  const { op, first, last, layer, target, button } = edit;
  if (!isProfileSize(b.length) || !Object.hasOwn(operations, op) || !Object.hasOwn(layerNames, layer))
    throw new Error('Unknown profile or button operation.');
  checkBounds(first, last);
  const count = last - first + 1;
  const physical = layer !== 'logical', logical = layer !== 'physical';
  if (physical && logicalOnly(op)) throw new Error('This operation is for logical outputs only.');
  if (op === 'number') return numberOutputs(b, Array.from({ length: count }, (_, i) => first + i), button);
  if (relocates(op)) {
    checkBounds(target, target + count - 1);
    if (target === first) throw new Error('Choose a different destination.');
    if (op === 'swap' && Math.abs(target - first) < count) throw new Error('Swap needs two non-overlapping ranges.');
    if (physical) checkPairs(b, target, target + count - 1, op === 'swap' ? first - target : 0);
  }
  if (op === 'fill') boundedIndex(target, LINES);
  if (op === 'restore') {
    const refusal = writeRefusal(original, b);
    if (refusal) throw new Error(refusal);
    if (physical) checkPairs(original, first, last);
  }
  if (physical) checkPairs(b, first, last, relocates(op) ? target - first : 0);
  const extended = hasExtension(b);
  const out = b.slice();
  const copy = (source: Uint8Array, from: number, to: number) => {
    const pair = (at: (n: number) => number) => out.set(source.subarray(at(from), at(from) + 2), at(to));
    if (logical) pair(logicalEntry);
    if (physical) {
      pair(physicalEntry);
      if (extended) pair(extensionEntry);
    }
  };
  if (op === 'move' || op === 'disable') {
    for (let i = first; i <= last; i++) {
      if (logical) setLogical(out, i, 'none');
      if (physical) {
        out.set([0x7f, 0xff], physicalEntry(i));
        if (extended) out.fill(0, extensionEntry(i), extensionEntry(i) + 2);
      }
    }
  }
  // Always read the original snapshot, even for an overlapping move or copy.
  for (let i = first; i <= last; i++) {
    if (op === 'auto') setLogical(out, i, 'auto');
    if (op === 'fill') copy(b, target, i);
    if (op === 'restore') copy(original, i, i);
    if (relocates(op)) {
      copy(b, i, target + i - first);
      if (op === 'swap') copy(b, target + i - first, i);
    }
  }
  if (physical && relocates(op)) {
    relocatePlainShifts(out, first, target, count);
    if (op === 'swap') relocatePlainShifts(out, target, first, count);
  }
  return out;
}
