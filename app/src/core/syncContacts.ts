import { NG_PAIR } from './block';
import { owners, physicalOf } from './physical';
import { physicalEntry } from './schema';
import { ngContact } from './v20';
import { ngFunction } from './v20Buttons';

/** A configuration match does not predict the position of a real toggle. */
export function syncContacts(b: Uint8Array, index: number) {
  const ng = b.length === NG_PAIR, owner = ng ? undefined : owners(b);
  const kind = (n: number) => ng ? ngFunction(b, 'contact', n) : owner![n] === n ? physicalOf(b, n) : undefined;
  if (kind(index) !== 'sync') throw new Error('Choose a physical Synchronize assignment.');
  const at = (ng ? ngContact(index) : physicalEntry(index)) + 1;
  const sync = !!(b[at] & 128), latch = !!(b[at] & 2), set = (b[at] >> 3) & 3;
  const toggles: number[] = [], latches: number[] = [];
  for (let i = 0; i < 128; i++) {
    const type = kind(i);
    if (sync && (b[at] & 1) && type === 'toggle') toggles.push(i);
    if (!latch || type !== 'alt') continue;
    const flags = b[(ng ? ngContact(i) : physicalEntry(i)) + 1];
    const group = (flags >> 2 & 3) ^ 3;
    if ((flags & 3) === 1 && (set === 3 || group === set + 1)) latches.push(i);
  }
  return { at, sync, latch, set, toggles, latches };
}
