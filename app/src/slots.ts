import { activeRestriction, slotStatus, waitForSlot } from './core/activeSlot';
import { BLOCK_SIZE, blockCrcOk, descriptorSize, hasProfileSelector, transferRefusal, withFixedCrc, writeRefusal } from './core/block';
import { detentWriteRefusal } from './core/detentGuard';
import { selectProfile, sendShort } from './core/commands';
import { saveBackup } from './core/library';
import { sleep, STATUS_OK, WRITE_STATUS } from './core/protocol';
import { afterRestart, exclusive, pendingOperation, preflight, readDevice, sameConfig, usbConflict, verifyPrimary, type Progress, type Repick, type Session } from './session';

type CheckedController = Awaited<ReturnType<typeof preflight>>;
export interface SlotSnapshot {
  slot: number;
  blank: boolean;
  data: Uint8Array;
}

function checkNumber(s: Session, slot: number) {
  if (!hasProfileSelector(s.original) || !Number.isInteger(slot) || slot < 1 || slot > 7)
    throw new Error('This profile slot is unavailable.');
  if (s.capability?.generation && descriptorSize(s.capability.generation) !== BLOCK_SIZE)
    throw new Error('This controller does not identify as XT2.');
}

export function slotWriteRefusal(s: Session, slot: number, draft: Uint8Array) {
  checkNumber(s, slot);
  if (!s.capability || descriptorSize(s.capability.generation) !== BLOCK_SIZE || !((s.capability.slots ?? 0) & 1))
    return 'Read device info first. Writing needs an XT2 inventory with a primary slot.';
  const pending = pendingOperation(s);
  if (pending) return pending;
  if (!s.unit || !s.transport)
    return 'Verify the primary profile on the connected controller first.';
  return activeRestriction(s.transport) || transferRefusal(s.original, draft) ||
    (!(s.capability.slots! & (1 << slot)) ? detentWriteRefusal(s.productId, s.original, draft) : null);
}

/** No acknowledgement exists. Read what the device selected and prove that returning to 0 succeeded. */
async function inspect(s: Session, checked: CheckedController, slot: number, allowBlank = false,
  replace?: { previous: Uint8Array; wanted: Uint8Array }): Promise<SlotSnapshot> {
  const { stick, token } = checked;
  checked.assertCurrent();
  s.slotPending = true;
  s.checked = { at: new Date(), how: 'check', ok: false };
  let transferring = false;
  try {
    await selectProfile(stick.transport, token, slot);
    const data = await stick.readBlock(token);
    const blank = data.every(x => x === 0) || data.every(x => x === 255);
    if (allowBlank) {
      if (!blank) throw new Error('The slot reported as empty returned data. Refresh device info before trying again.');
    } else {
      if (blank || !blockCrcOk(data)) throw new Error('The slot has no valid profile.');
      const refusal = writeRefusal(s.original, data);
      if (refusal) throw new Error(refusal);
    }
    if (replace) {
      if (!replace.previous.every((x, i) => data[i] === x))
        throw new Error('The slot changed after review. Read it again before writing.');
      if (sameConfig(s.original, data)) throw new Error('Slot selection could not be verified.');
      // Mirror the vendor selector immediately before the write, after inspecting the target.
      checked.assertCurrent();
      await selectProfile(stick.transport, token, slot, 'write');
      checked.assertCurrent();
      s.checked = { at: new Date(), how: 'write', ok: false };
      transferring = true;
      const status = await stick.writeBlock(token, replace.wanted);
      if (status !== STATUS_OK) {
        const reason = WRITE_STATUS[status] ?? 'status 0x' + status.toString(16);
        throw new Error('Slot write unconfirmed (' + reason + '). Restart and check both profiles.');
      }
    }
    return { data, slot, blank };
  } finally {
    // A failed transfer might still be consuming continuation frames. Never send a command into it.
    if (!transferring) {
      await selectProfile(stick.transport, token, 0);
      const restored = await stick.readBlock(token);
      if (!blockCrcOk(restored) || !sameConfig(s.original, restored))
        throw new Error('Could not verify the primary profile. Restart the device and reconnect.');
      s.slotPending = false;
      s.checked = { at: new Date(), how: 'check', ok: true };
    }
  }
}

export function readSlot(s: Session, slot: number) {
  checkNumber(s, slot);
  return exclusive(s, async () => (await inspect(s, await preflight(s), slot)).data);
}

export type ApproveSlot = (target: SlotSnapshot, wanted: Uint8Array) => Promise<boolean>;

/** Back up both profiles and check for drift after the user reviews the alternate. */
export async function writeSlot(s: Session, slot: number, draft: Uint8Array, approve: ApproveSlot, progress: Progress, repick?: Repick) {
  const refusal = slotWriteRefusal(s, slot, draft);
  if (refusal) throw new Error(refusal);
  const empty = !(s.capability!.slots! & (1 << slot));
  const wanted = withFixedCrc(draft);
  return exclusive(s, async () => {
    progress('Checking the primary profile and slot ' + slot + '…');
    const before = await inspect(s, await preflight(s), slot, empty);
    if (sameConfig(s.original, before.data))
      throw new Error('The slot returned the primary profile. The device may have ignored selection. Writing is disabled.');
    const unsafe = detentWriteRefusal(s.productId, before.blank ? s.original : before.data, wanted);
    if (unsafe) throw new Error(unsafe);
    if (sameConfig(wanted, before.data)) throw new Error('This slot already contains the requested settings.');
    if (!await approve({ ...before, data: before.data.slice() }, wanted.slice())) return;
    progress('Saving and verifying recovery profiles…');
    if (s.source === 'device') {
      await saveBackup(s, s.original, 'Primary before writing slot ' + slot);
      if (!before.blank) await saveBackup(s, before.data, 'Before replacing slot ' + slot);
    }

    progress('Checking both profiles again and writing slot ' + slot + '…');
    const verified = await preflight(s);
    await inspect(s, verified, slot, empty, { previous: before.data, wanted });
    const primary = await afterRestart(s, verified.unit, progress, repick, true);
    if (!sameConfig(primary, s.original))
      throw new Error('The primary profile changed during a slot write. Check the controller and restore your backup.');
    progress('Reading slot ' + slot + ' back and checking the primary again…');
    const result = await inspect(s, await preflight(s), slot);
    s.checked = { at: new Date(), how: 'write', ok: sameConfig(result.data, wanted) };
    if (!s.checked.ok) throw new Error('The slot did not match the requested profile. Check it again or restore your backup.');
    return result;
  });
}

export function knownSlots(s: Session) {
  const info = s.capability;
  if (!info || usbConflict(s) || !hasProfileSelector(s.original) || descriptorSize(info.generation) !== BLOCK_SIZE ||
      info.slots === undefined || !(info.slots & 1)) return;
  return info.slots;
}

/** The caller holds the USB transaction. Include only the inventory the user actually read. */
export async function collectSlots(s: Session, checked: CheckedController, progress: Progress) {
  const slots = knownSlots(s);
  if (slots === undefined && s.original.length === BLOCK_SIZE && ((s.capability?.slots ?? 0) & 0xfe))
    throw new Error('Additional profiles reported without a verified XT2 inventory. Read device info before backing up.');
  // Without a complete inventory there might be no alternate read to
  // restore the selector. Never label the initially addressed block slot 0.
  const primary = await verifyPrimary(s, checked);
  const profiles = new Map<number, Uint8Array>([[0, primary.slice()]]);
  if (slots !== undefined) {
    for (let slot = 1; slot <= 7; slot++) {
      if (!(slots & (1 << slot))) continue;
      checkNumber(s, slot);
      progress('Reading profile slot ' + slot + ' and verifying the primary…');
      const { data } = await inspect(s, checked, slot);
      profiles.set(slot, data);
    }
  }
  return profiles;
}

export type SwitchMode = 'temporary' | 'active';

export function switchRefusal(s: Session, slot: number) {
  const info = s.capability;
  if (!s.transport?.onInput || !s.unit || s.source === 'file') return 'Connect a controller with live joystick reports.';
  if (!hasProfileSelector(s.original))
    return 'Switching requires XT2 firmware with onboard profile support.';
  if (!info || descriptorSize(info.generation) !== BLOCK_SIZE || !((info.slots ?? 0) & 1)) return 'Read device info to verify the XT2 slot inventory.';
  if (info.multiDevice) return 'Active profile switching is unavailable in MultiDevice mode.';
  if (info.multiDevice === undefined) return 'The USB information did not confirm single-device mode.';
  const pending = pendingOperation(s);
  if (pending) return pending;
  if (!Number.isInteger(slot) || slot < 0 || slot > 7 || !(info.slots! & (1 << slot))) return 'Select an occupied slot.';
  if (slotStatus(s.transport).uncertain) return 'Check the active slot first.';
  return '';
}

export function checkActiveSlot(s: Session) {
  return exclusive(s, async () => {
    const t = s.transport!;
    const slot = await waitForSlot(t);
    Object.assign(slotStatus(t), { reported: slot, uncertain: false });
    return slot;
  });
}

/** VKB-Link 0.8.2 Set_Profile_N. This changes the running profile independently of the
 * plain 0x17 read/write selector. Never substitute a full configuration write. */
export function switchSlot(s: Session, slot: number, mode: SwitchMode, progress: Progress,
  automatic?: { reviewed: { slot: number; block: Uint8Array }; stillWanted: () => Promise<boolean> }) {
  return exclusive(s, async () => {
    const refusal = switchRefusal(s, slot);
    if (refusal) throw new Error(refusal);
    if (mode !== 'temporary' && mode !== 'active') throw new Error('Unknown switching mode.');
    if (automatic && (mode !== 'temporary' || automatic.reviewed.slot !== slot))
      throw new Error('Automatic activation needs a reviewed on-the-fly slot.');
    const t = s.transport!;
    const { original, capability, unit } = s;
    const status = slotStatus(t);
    progress('Checking the running slot. Move a control if needed…');
    const before = await waitForSlot(t);
    status.reported = before;
    if (before === slot && mode === 'temporary') return false;
    progress('Checking controller identity and configuration…');
    const assertCurrent = () => {
      if (s.transport !== t || s.original !== original || s.capability !== capability || s.unit !== unit || status.reported !== before)
        throw new Error('The active controller or slot changed during the check.');
      const issue = switchRefusal(s, slot);
      if (issue) throw new Error(issue);
    };
    // Automatic returns must address slot 0 even while a different slot
    // is running. Nonzero targets are addressed and restored by inspect.
    const read = await readDevice(t, unit, { size: original.length, restorePrimary: !!automatic && slot === 0 });
    const { token, block } = read;
    assertCurrent();
    if ((before === 0 || automatic) && !sameConfig(original, block)) {
      s.checked = { how: 'check', at: new Date(), ok: false };
      throw new Error('The primary profile changed. Check the controller before switching.');
    }
    if (automatic) {
      // A game can start hours after verification. Read the target again
      // without giving up the USB lock. inspect restores and checks the
      // transfer selector independently of the running profile.
      progress('Checking the reviewed settings in slot ' + slot + '…');
      const actual = slot ? (await inspect(s, { ...read, assertCurrent }, slot)).data : block;
      const expected = automatic.reviewed.block;
      if (actual.length !== expected.length || actual.some((byte, i) => byte !== expected[i]))
        throw new Error('Slot ' + slot + ' changed. Review the game rule again. No switch was sent.');
    }
    if (t.pace) await sleep(1000);
    if (automatic) {
      assertCurrent();
      progress('Confirming the game is still matched…');
      if (!await automatic.stillWanted()) throw new Error('The game changed before the slot command. No switch was sent.');
    }
    assertCurrent();
    progress('Waiting for slot ' + slot + ' in the live joystick report…');
    status.uncertain = true;
    await sendShort(t, token, 'profile', (mode === 'temporary' ? 0x50 : 0xa0) | slot);
    status.reported = await waitForSlot(t, slot);
    status.uncertain = false;
    if (!slot) {
      progress('Verifying the primary settings…');
      await preflight(s);
    }
    return true;
  });
}
