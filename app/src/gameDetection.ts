import { activeRestriction } from './core/activeSlot';
import { forGame, validateRules, type GameRule } from './core/games';
import { getProfile, loadRules } from './core/library';
import { checkGameSlots, type VerifiedSlots } from './gameSlots';
import { exclusive, preflight, type Progress, type Session } from './session';
import { readMetadata } from './usbMetadata';

export interface GameControl {
  rules: GameRule[];
  ready: () => string;
  begin: (verified?: VerifiedSlots) => void;
  stop: () => void;
}

export interface GameMember {
  id: number;
  session: Session;
  games: GameControl;
}

export function gameGroupIssue({ session: s, games }: GameMember) {
  const reason = games.ready() || activeRestriction(s.transport);
  if (reason) return reason;
  if (!s.unit || !s.transport || s.source === 'file' || !s.checked?.ok || s.slotPending || s.maskPending || s.calibrationPending)
    return 'Reconnect and check the controller first.';
  return '';
}

function requireReady(member: GameMember) {
  const reason = gameGroupIssue(member);
  if (reason) throw new Error(reason);
  const enabled = validateRules(member.games.rules).filter(r => r.enabled);
  if (!enabled.some(r => r.game)) throw new Error('Enable a game rule first.');
  return enabled;
}

async function verifyRules(unit: string, rules: GameRule[]) {
  if (JSON.stringify(await loadRules(unit)) !== JSON.stringify(rules))
    throw new Error('Game rules changed in another workspace. Reopen this controller to load the current rules.');
}

/** Prepare every selected controller before enabling any watcher. The HID
 * selector and global USB lock allow only one verification at a time. */
export async function startGameGroup(members: GameMember[], progress: Progress, current = (_member: GameMember) => true) {
  if (!members.length || new Set(members.map(m => m.session.unit)).size !== members.length)
    throw new Error('Select at least one controller and each controller only once.');
  const prepared: Array<() => void> = [];
  const checks: Array<() => void> = [];
  for (const member of members) {
    const { id, session: s, games } = member;
    const title = '#' + id + ' · ' + s.name;
    const step = (text: string) => progress(title + ' · ' + text);
    try {
      const enabled = requireReady(member);
      const { unit, transport, original } = s;
      step('Checking saved rules…');
      await verifyRules(unit!, games.rules);
      const seen = new Map<string, Awaited<ReturnType<typeof getProfile>>>();
      for (const r of enabled) {
        if (r.slot !== undefined) continue;
        const p = seen.get(r.profile) ?? await getProfile(r.profile);
        seen.set(r.profile, p);
        forGame(s, p, r);
      }

      let verified: VerifiedSlots | undefined;
      if (enabled.some(r => r.slot !== undefined)) {
        if (!s.capability?.slots && (s.source === 'demo' || globalThis.window?.unleashed?.usbStrings)) {
          step('Reading the onboard profile list…');
          await readMetadata(s, 'info');
        }
        verified = await checkGameSlots(s, enabled, step);
      } else if (enabled.some(r => r.automatic)) {
        step('Checking the controller and current settings…');
        await exclusive(s, () => preflight(s));
      }
      const { capability } = s;
      checks.push(() => {
        if (!current(member)) throw new Error(title + ' changed. Check its game rules again.');
        requireReady(member);
        if (s.unit !== unit || s.transport !== transport || s.original !== original || s.capability !== capability)
          throw new Error(title + ' changed during verification. Check the controller again.');
      });
      prepared.push(() => games.begin(verified));
    } catch (error) {
      throw new Error(title + ' · ' + (error instanceof Error ? error.message : 'Could not verify this controller.'));
    }
  }
  // Check for concurrent rule edits and disconnected workspaces once more.
  await Promise.all(members.map(({ session, games }) => verifyRules(session.unit!, games.rules)));
  for (const check of checks) check();
  for (const begin of prepared) begin();
}
