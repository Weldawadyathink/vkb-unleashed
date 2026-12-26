import { CLASSIC_SIZE, firmwareWord, hasButtonExtension, isProfileSize } from './block';
import { checkPairs, relocatePlainShifts, type Layer } from './buttonGroup';
import { encoderMultipliers } from './encoder';
import { multiplierUses } from './encoderTable';
import { eventAt, ledCount } from './lighting';
import { applyLogicExtension, hasPulse, LOGIC_COUNT, logicBase, logicExtension } from './logic';
import { extensionEntry } from './physical';
import { LED_EVENT_SIZE, LINES, logicalEntry, physicalEntry } from './schema';

export type RecordArea = 'buttons' | 'leds' | 'logic';

export function recordCount(b: Uint8Array, area: RecordArea) {
  if (!isProfileSize(b.length)) throw new Error('Unknown profile size.');
  switch (area) {
    case 'buttons': return LINES;
    case 'leds': return ledCount(b);
    case 'logic': return b.length === CLASSIC_SIZE ? 0 : LOGIC_COUNT;
  }
}

function checkRange(total: number, first: number, last: number) {
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 0 || first > last)
    throw new Error('Choose the first and last entry in order.');
  if (last >= total) throw new Error('The selected range extends beyond entry ' + total + '.');
}

type Part = { offset: (i: number) => number; bytes: Uint8Array };
export type RecordCopy = ReturnType<typeof copyRecords>;

/** Only the selected byte ranges stay in this window. No profiles, USB IDs or system clipboard access. */
export function copyRecords(b: Uint8Array, area: RecordArea, first: number, last: number, layer: Layer = 'both') {
  checkRange(recordCount(b, area), first, last);
  const parts: Part[] = [];
  const multipliers: { index: number; value: number }[] = [];
  let pulse: Uint8Array | undefined;
  const take = (offset: Part['offset'], size: number) => {
    parts.push({ offset, bytes: b.slice(offset(first), offset(last) + size) });
  };
  if (area === 'buttons') {
    if (layer !== 'logical') {
      checkPairs(b, first, last);
      take(physicalEntry, 2);
      if (hasButtonExtension(b)) {
        take(extensionEntry, 2);
        multiplierUses(b, first, last).forEach((users, index) => {
          if (users.length) multipliers.push({ index, value: encoderMultipliers[index].read(b) });
        });
      }
    }
    if (layer !== 'physical') take(logicalEntry, 2);
  } else if (area === 'leds') {
    take(eventAt, LED_EVENT_SIZE);
  } else {
    take(logicBase, 8);
    if (hasPulse(b)) pulse = b.slice(logicExtension(first), logicExtension(last) + 4);
  }
  return { area, layer, first, last, parts, pulse, multipliers, firmware: firmwareWord(b), size: b.length };
}

export function multiplierDifferences(b: Uint8Array, copy: RecordCopy) {
  return copy.multipliers.flatMap(({ index, value }) => {
    const here = encoderMultipliers[index].read(b);
    return here !== value ? ['Multiplier ' + (index + 1) + ' uses ' + (here || 'an unset value') +
      ' here. The copied encoder used ' + (value || 'an unset value') + '.'] : [];
  });
}

export function pasteRecords(b: Uint8Array, copy: RecordCopy, target: number) {
  const { area, first, last, layer } = copy;
  if (copy.size !== b.length || copy.firmware !== firmwareWord(b))
    throw new Error('Use the same profile format and firmware version as the copy.');
  const end = target + last - first;
  checkRange(recordCount(b, area), target, end);
  const physical = area === 'buttons' && layer !== 'logical';
  if (physical) checkPairs(b, target, end);
  const out = b.slice();
  for (const { offset, bytes } of copy.parts) out.set(bytes, offset(target));
  if (copy.pulse) for (let n = 0; n <= last - first; n++) applyLogicExtension(out, target + n, copy.pulse, n * 4);
  // Check again with the new records to catch encoder alignment and register boundaries.
  if (physical) {
    checkPairs(out, target, end);
    relocatePlainShifts(out, first, target, end - target + 1);
  }
  return out;
}
