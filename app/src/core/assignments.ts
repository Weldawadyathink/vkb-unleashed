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
    const changed = lineChanged(block, original, i);
    const paired = owner[i] !== i;
    const job = paired ? 'Pair · ' + (owner[i] + 1) : physicalFunction(block, i).kind;
    const output = outputName(block, i);
    const active = !!wired || changed || paired || used.has(i + 1) || block[at] !== 255 ||
      block[at + 1] !== 255 || outputOf(block, i) !== 'auto';
    return { i, wired, active, output, job, changed, owner: owner[i],
      text: [i + 1, wired?.name ?? '', wired?.owner ?? '', job, output].join(' ').toLowerCase() };
  });
}
