import { reportedSlot } from './input';
import type { Transport } from './protocol';

export interface SlotStatus {
  reported?: number;
  uncertain?: boolean;
}
const state = new WeakMap<Transport, SlotStatus>();

/** Status belongs to the live USB handle, not to an editor draft or a file. */
export function slotStatus(t?: Transport): SlotStatus {
  if (!t) return {};
  let value = state.get(t);
  if (!value) { value = {}; state.set(t, value); }
  return value;
}

export function activeRestriction(t?: Transport) {
  const status = slotStatus(t);
  if (status.uncertain) return 'The active profile is unconfirmed. Check the active slot in Diagnostics.';
  if (status.reported) return 'Slot ' + status.reported + ' is active. Return to slot 0 in Diagnostics before changing controller settings.';
  return '';
}

/** No allocation or rerender on identical status. Use only for profiles with the XT2 status layout. */
export function observeSlot(t: Transport, changed: () => void) {
  const status = slotStatus(t);
  return t.onInput?.((id, data) => {
    if (id !== 1) return;
    const slot = reportedSlot(data);
    if (slot === undefined || slot === status.reported) return;
    status.reported = slot;
    changed();
  });
}

/** Require a fresh report. A cached selection cannot confirm a new command. */
export function waitForSlot(t: Transport, expected?: number, ms = 4000) {
  return new Promise<number>((resolve, reject) => {
    if (!t.onInput) { reject(new Error('Live joystick reports are unavailable.')); return; }
    let off: (() => void) | undefined;
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      off?.();
      reject(new Error(expected === undefined ? 'No valid active profile report. Move a control and check again.' :
        'The controller did not confirm slot ' + expected + '. Check the active slot before continuing.'));
    }, ms);
    try {
      off = t.onInput((id, data) => {
        if (settled || id !== 1) return;
        const slot = reportedSlot(data);
        if (slot === undefined || (expected !== undefined && expected !== slot)) return;
        settled = true;
        clearTimeout(timer);
        off?.();
        resolve(slot);
      });
      if (settled) off(); // Synchronous initial report, as with the simulator.
    } catch (e) {
      clearTimeout(timer);
      reject(e);
    }
  });
}
