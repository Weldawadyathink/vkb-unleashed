import { BLOCK_SIZE, firmwareWord } from './block';
import { detentAddresses, detentControls, extended, readDetent, resizeSet, totalSets, typeLabels, type Throttle } from './detents';
import { boundedIndex } from './settings';

export type DetentCopy = ReturnType<typeof copyDetents>;

function checkRange(b: Uint8Array, family: Throttle, first: number, last: number) {
  if (b.length !== BLOCK_SIZE) throw new Error('Choose an XT2 profile.');
  const count = totalSets(b, family);
  boundedIndex(first, count);
  boundedIndex(last, count);
  if (last < first) throw new Error('Choose the first and last set in order.');
}

/** The in-app clipboard holds only the selected records and their layout.
 * Fixed sets include the slots hidden by the standard STECS view. */
export function copyDetents(b: Uint8Array, family: Throttle, first: number, last: number) {
  checkRange(b, family, first, last);
  const wide = family === 'tecsXT', size = wide ? 8 : 6;
  const entries = Array.from({ length: last - first + 1 }, (_, i) => {
    const set = first + i;
    const rows = detentAddresses(b, set, family).map(at => ({
      raw: b.slice(at, at + size), stop: readDetent(b, at, family),
    }));
    return { rows, name: wide ? b.slice(0x740 + set * 16, 0x740 + (set + 1) * 16) : undefined };
  });
  return { family, variable: extended(b, family), firmware: firmwareWord(b), entries };
}

export function pasteDetents(b: Uint8Array, family: Throttle, copy: DetentCopy, target: number, travelOnly: boolean) {
  const { entries } = copy;
  checkRange(b, family, target, target + entries.length - 1);
  if (family !== copy.family || copy.variable !== extended(b, family))
    throw new Error('Choose the same throttle layout and table as the copied detents.');
  if (!travelOnly && firmwareWord(b) !== copy.firmware)
    throw new Error('Whole sets need the same firmware version. Try positions and widths only.');
  const out = b.slice();
  if (!travelOnly && copy.variable) {
    // Release unused rows first. An intermediate expansion could otherwise fail
    // in a full pool, even when the replacements fit together.
    for (const grow of [false, true]) entries.forEach(({ rows }, i) => {
      const set = target + i;
      let n = detentAddresses(out, set, family).length;
      while (grow ? n < rows.length : n > rows.length) {
        resizeSet(out, set, grow ? { append: true } : { remove: n - 1 });
        n += grow ? 1 : -1;
      }
    });
  }
  entries.forEach(({ rows, name }, i) => {
    const set = target + i, dest = detentAddresses(out, set, family);
    if (rows.length !== dest.length)
      throw new Error('Set ' + (set + 1) + ' has a different number of stops. Match the sets first.');
    if (name && !travelOnly) out.set(name, 0x740 + set * 16);
    rows.forEach(({ raw, stop }, n) => {
      const at = dest[n];
      if (!travelOnly) { out.set(raw, at); return; }
      const other = readDetent(out, at, family);
      if (stop.type !== other.type || !typeLabels(family)[stop.type])
        throw new Error('Match the shape in set ' + (set + 1) + ', detent ' + (n + 1) + ' before transferring measurements.');
      if (!stop.type) return;
      const fields = detentControls(out, at, family);
      fields.position.write(out, stop.position);
      fields.width.write(out, stop.width);
    });
  });
  return out;
}
