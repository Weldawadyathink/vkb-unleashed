import { ngContact } from './v20';
import { ngFunction } from './v20Buttons';
import { createEncoder, encoderPair, encoderSettings } from './v20Encoder';
import { ngAllocation } from './v20Units';

function unavailable(b: Uint8Array, first: number) {
  if (first > 127) return 'Outside contact range';
  const line = first - 1;
  if (encoderPair(b, line) === 'encoder') return 'Existing encoder kept';
  if (first > 126) return 'Choose a lower output in Buttons';
  for (const index of [line, line + 1]) {
    const type = ngFunction(b, 'contact', index);
    if (type === 'none' || type === 'noFunction' && b[ngContact(index) + 1] === 255 && b[ngContact(index) + 2] === 255) continue;
    // A shifted momentary button has an active destination to preserve.
    if (type !== 'button' || (b[ngContact(index)] & 3) !== 3)
      return 'Contact ' + (index + 1) + ' already assigned';
  }
  return '';
}

/** Reserve every pair but configure only eligible pairs the user selected.
 * Shared starting numbers and profile-specific contacts are separate edits
 * in the same draft. Never reset padding, virtual lines or logical outputs. */
export function ngUnitEncoders(data: Uint8Array, selected: ReadonlySet<number>) {
  const { pairs, ...plan } = ngAllocation(data, true);
  const rows = pairs.map(p => ({ ...p, reason: unavailable(data, p.first) }));
  if (!plan.next) return { ...plan, rows };
  for (const encoder of selected) {
    const pair = rows.find(p => p.encoder === encoder);
    if (!pair || pair.reason) throw new Error('Choose an available unit encoder.');
    const line = pair.first - 1;
    createEncoder(plan.next, line);
    encoderSettings(plan.next, line)[0].write(plan.next, 0);
  }
  return { ...plan, rows };
}
