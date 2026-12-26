import { hex } from './core/bytes';
import { unsafeAutomatic, validateRules, type GameRule, type SlotRule } from './core/games';
import { exclusive, preflight, sameConfig, verifyPrimary, type Progress, type Session } from './session';
import { checkActiveSlot, readSlot, switchRefusal, switchSlot } from './slots';

/** A rule references the reviewed contents. Device slot numbers alone can go stale. */
export async function reviewGameSlot(s: Session, slot: number) {
  const error = switchRefusal(s, slot);
  if (error) throw new Error(error);
  if (await checkActiveSlot(s)) throw new Error('Return to slot 0 in Diagnostics before reviewing game profiles.');
  const block = slot ? await readSlot(s, slot) : await exclusive(s, async () => verifyPrimary(s, await preflight(s)));
  if (slot && sameConfig(s.original, block))
    throw new Error('This slot returned the primary settings. Select slot 0 instead.');
  if (unsafeAutomatic(s.original, block))
    throw new Error('Device, calibration, interface or unknown settings differ. Use a manual switch in Diagnostics.');
  const digest = await crypto.subtle.digest('SHA-256', block.slice());
  return { slot, block, fingerprint: hex(new Uint8Array(digest), '') };
}

export type SlotReview = Awaited<ReturnType<typeof reviewGameSlot>>;

export async function checkGameSlots(s: Session, rules: GameRule[], progress: Progress) {
  const verified = new Map<number, SlotReview>();
  const { unit, transport, capability, original } = s;
  for (const r of validateRules(rules)) {
    if (!r.enabled || r.slot === undefined) continue;
    if (!verified.has(r.slot)) {
      progress('Verifying stored settings in slot ' + r.slot + '…');
      verified.set(r.slot, await reviewGameSlot(s, r.slot));
    }
    if (verified.get(r.slot)?.fingerprint !== r.fingerprint)
      throw new Error('Slot ' + r.slot + ' changed. Edit its game rule to review the current profile.');
  }

  // Rebooting, re-reading device info or adopting another baseline invalidates this verification.
  return (current: Session, rule: SlotRule, progress: Progress, stillWanted: () => boolean | Promise<boolean>) => {
    const reviewed = verified.get(rule.slot);
    const sameSession = () => current.unit === unit && current.transport === transport &&
      current.capability === capability && current.original === original &&
      reviewed?.slot === rule.slot && reviewed.fingerprint === rule.fingerprint;
    if (!reviewed || !sameSession()) throw new Error('The controller session changed. Verify the onboard slots and restart game detection.');
    return switchSlot(current, rule.slot, 'temporary', progress, {
      reviewed, stillWanted: async () => await stillWanted() && sameSession(),
    });
  };
}

export type VerifiedSlots = Awaited<ReturnType<typeof checkGameSlots>>;
