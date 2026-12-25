import { loadBlockFile, writeRefusal } from './block';
import { changesByArea, importSettings } from './draft';
import { foreignSigns } from './identity';
import type { Profile } from './library';
import type { Session } from '../session';

export type GameRule = {
  /** Empty matches the transition back to no recognized game running. */
  game: string;
  profile: string;
  version: number;
  automatic: boolean;
  enabled: boolean;
};

export const MAX_RULES = 64;
export const WRITE_INTERVAL = 120000;

export function validateRules(rules: GameRule[]) {
  if (!Array.isArray(rules) || rules.length > MAX_RULES) throw new Error('Use up to 64 game rules per controller.');
  const names = new Set<string>();
  for (const r of rules) {
    if (!r || typeof r.game !== 'string' || r.game.length > 128 || r.game !== r.game.trim() ||
      /[\\/:\x00-\x1f]/.test(r.game) || ['.', '..'].includes(r.game) ||
      !r.profile || typeof r.profile !== 'string' || !Number.isSafeInteger(r.version) ||
      typeof r.automatic !== 'boolean' || typeof r.enabled !== 'boolean')
      throw new Error('Use the executable name only, without a path or arguments.');
    if (names.has(r.game.toLowerCase())) throw new Error('A rule already exists for this game or exit action.');
    names.add(r.game.toLowerCase());
  }
  return rules;
}

export const ruleName = (r: GameRule) => r.game || 'When games close';

/** Ignore one-off process snapshots, keep priority deterministic and never fire on idle startup. */
export function matcher(rules: GameRule[]) {
  const ordered = validateRules(rules).filter(r => r.enabled);
  const exit = ordered.find(r => !r.game);
  let last: GameRule | null = null, active: GameRule | null = null;
  return (running: string[]): { rule: GameRule | null } | undefined => {
    const names = new Set(running.map(s => s.toLowerCase()));
    const match = ordered.find(r => r.game && names.has(r.game.toLowerCase())) ?? null;
    if (last !== match) { last = match; return; }
    if (match === active) return;
    active = match;
    return { rule: match ?? exit ?? null };
  };
}

export function forGame(session: Session, profile: Profile, rule: GameRule) {
  if (!session.unit || profile.kind !== 'profile' || profile.id !== rule.profile || profile.updated !== rule.version)
    throw new Error('This profile changed. Recreate the rule to review the new version.');
  const block = loadBlockFile(profile.file);
  const refusal = writeRefusal(session.original, block);
  if (refusal) throw new Error(refusal);
  const next = importSettings(session.original, block, 'preserve');
  if (rule.automatic) {
    if (!profile.verified || profile.unit !== session.unit || session.productId !== profile.productId)
      throw new Error('Automatic writes require a profile saved from this controller after verification.');
    if (foreignSigns(session.original, next).length || changesByArea(session.original, next).some(r =>
      [0x00a, 0x31c, 0x330, 0x5e0, 0x6ba, 0xdb2].includes(r.start)))
      throw new Error('Device, interface or unknown settings differ. Use a review rule for this profile.');
  }
  return next;
}

export type SwitchGuard = { busy: boolean; changed: boolean; disconnected: boolean; checked: boolean; lastAttempt: number };
export function needsReview(guard: SwitchGuard, now: number) {
  if (guard.disconnected || !guard.checked) return 'Check the controller first.';
  if (guard.changed) return 'Your current edits have been kept.';
  if (guard.busy) return 'The workspace was in use.';
  if (guard.lastAttempt && now - guard.lastAttempt < WRITE_INTERVAL) return 'A recent automatic write needs a two-minute cooldown.';
  return '';
}
