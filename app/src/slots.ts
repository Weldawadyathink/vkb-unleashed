import { BLOCK_SIZE, blockCrcOk, firmwareWord, transferRefusal, withFixedCrc, writeRefusal } from './core/block';
import { sendShort } from './core/commands';
import { saveBackup } from './core/library';
import { sleep, STATUS_OK, WRITE_STATUS } from './core/protocol';
import { afterRestart, exclusive, preflight, sameConfig, type Progress, type Repick, type Session } from './session';

type CheckedController = Awaited<ReturnType<typeof preflight>>;
export interface SlotSnapshot {
  slot: number;
  blank: boolean;
  data: Uint8Array;
}

function checkNumber(s: Session, slot: number) {
  if (s.original.length !== BLOCK_SIZE || firmwareWord(s.original) <= 0x219e || !Number.isInteger(slot) || slot < 1 || slot > 7)
    throw new Error('This profile slot is unavailable.');
  if (s.capability?.generation && !s.capability.generation.startsWith('XT2'))
    throw new Error('This controller does not identify as XT2.');
}

export function slotWriteRefusal(s: Session, slot: number, draft: Uint8Array) {
  checkNumber(s, slot);
  if (!s.capability?.generation.startsWith('XT2') || !((s.capability.slots ?? 0) & 1))
    return 'Read device info first. Writing needs an XT2 inventory with a primary slot.';
  if (s.maskPending) return 'Restart and reconnect after the interrupted section write.';
  if (!s.unit || !s.transport || s.slotPending)
    return 'Verify the primary profile on the connected controller first.';
  return transferRefusal(s.original, draft);
}

async function select({ token, stick }: CheckedController, slot: number, wait = 50) {
  await sendShort(stick.transport, token, 'profile', slot);
  if (stick.transport.pace) await sleep(wait);
}

/** No acknowledgement exists. Read what the device selected and prove that returning to 0 succeeded. */
async function inspect(s: Session, checked: CheckedController, slot: number, allowBlank = false,
  replace?: { previous: Uint8Array; wanted: Uint8Array }): Promise<SlotSnapshot> {
  const { stick, token } = checked;
  s.slotPending = true;
  s.checked = { at: new Date(), how: 'check', ok: false };
  let transferring = false;
  try {
    await select(checked, slot);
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
      await select(checked, slot, 10);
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
      await select(checked, 0);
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

/** The caller holds the USB transaction. Include only the inventory the user actually read. */
export async function collectSlots(s: Session, checked: CheckedController, progress: Progress) {
  const profiles = new Map<number, Uint8Array>([[0, checked.block.slice()]]);
  const slots = s.original.length === BLOCK_SIZE ? s.capability?.slots : undefined;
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
