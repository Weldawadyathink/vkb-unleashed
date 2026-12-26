import { outputName, outputOf } from './outputs';
import { lineChanged, owners, referencedLines } from './physical';
import { physicalEntry, physicalFunction } from './schema';
import type { Control } from './wiring';

/** The same definition of an active line drives the report and the editor. */
export function assignments(block: Uint8Array, original: Uint8Array, controls: Map<number, Control>) {
  const owner = owners(block), used = referencedLines(block);
  return Array.from({ length: 128 }, (_, i) => {
    const at = physicalEntry(i);
    const wired = controls.get(i + 1);
    // Changing only the second half must still make the owner selectable for reset.
    const changed = lineChanged(block, original, i) || (i < 127 && owner[i + 1] === i &&
      (block[at + 2] !== original[at + 2] || block[at + 3] !== original[at + 3]));
    const paired = owner[i] !== i;
    const job = paired ? 'Pair · ' + (owner[i] + 1) : physicalFunction(block, i).kind;
    const output = outputName(block, i);
    const active = !!wired || changed || paired || used.has(i + 1) || block[at] !== 255 ||
      block[at + 1] !== 255 || outputOf(block, i) !== 'auto';
    return { i, wired, active, output, job, changed, owner: owner[i],
      text: [i + 1, wired?.name ?? '', wired?.detected ?? '', wired?.owner ?? '', job, output].join(' ').toLowerCase() };
  });
}
