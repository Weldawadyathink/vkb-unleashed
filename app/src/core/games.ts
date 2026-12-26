import { loadBlockFile, writeRefusal } from './block';
import { changesByArea, importSettings } from './draft';
import { foreignSigns } from './identity';
import { REGIONS } from './schema';
import type { Profile } from './library';
import type { Session } from '../session';

type RuleBase = {
  /** Empty matches the transition back to no recognized game running. */
  game: string;
  enabled: boolean;
};
export type LibraryRule = RuleBase & { slot?: undefined; profile: string; version: number; automatic: boolean };
export type SlotRule = RuleBase & { slot: number; fingerprint: string; automatic: true };
export type GameRule = LibraryRule | SlotRule;

export const MAX_RULES = 64;
export const WRITE_INTERVAL = 120000;

export function validGameName(name: unknown): name is string {
  return typeof name === 'string' && name.length <= 128 && name === name.trim() &&
    !/[\\/:\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(name) && !['.', '..'].includes(name);
}

export function validateRules(rules: GameRule[]) {
  if (!Array.isArray(rules) || rules.length > MAX_RULES) throw new Error('Use up to 64 game rules per controller.');
  const names = new Set<string>();
  for (const r of rules) {
    if (!r || !validGameName(r.game) || typeof r.automatic !== 'boolean' || typeof r.enabled !== 'boolean')
      throw new Error('Use the executable name only, without a path or arguments.');
    if (r.slot === undefined) {
      if (!r.profile || typeof r.profile !== 'string' || !Number.isSafeInteger(r.version) || 'fingerprint' in r)
        throw new Error('Missing or invalid library profile.');
    } else if (!Number.isInteger(r.slot) || r.slot < 0 || r.slot > 7 || !r.automatic ||
               typeof r.fingerprint !== 'string' || !/^[a-f0-9]{64}$/i.test(r.fingerprint) || 'profile' in r || 'version' in r) {
      throw new Error('Invalid onboard slot rule.');
    }
    if (names.has(r.game.toLowerCase())) throw new Error('A rule already exists for this game or exit action.');
    names.add(r.game.toLowerCase());
  }
  return rules;
}

export const ruleName = (r: GameRule) => r.game || 'When games close';

/** Priority is always determined by the controller's rules, including the
 * last snapshot taken immediately before a hardware action. */
export function firstGame(rules: GameRule[], running: string[]) {
  const names = new Set(running.map(s => s.toLowerCase()));
  return rules.find(r => r.enabled && r.game && names.has(r.game.toLowerCase())) ?? null;
}

/** Ignore one-off process snapshots, keep priority deterministic and never fire on idle startup. */
export function matcher(rules: GameRule[]) {
  const ordered = validateRules(rules).filter(r => r.enabled);
  const exit = ordered.find(r => !r.game);
  let last: GameRule | null = null, active: GameRule | null = null;
  return (running: string[]): { rule: GameRule | null } | undefined => {
    const match = firstGame(ordered, running);
    if (last !== match) { last = match; return; }
    if (match === active) return;
    active = match;
    return { rule: match ?? exit ?? null };
  };
}

export function forGame(session: Session, profile: Profile, rule: GameRule) {
  if (rule.slot !== undefined || !session.unit || profile.kind !== 'profile' || profile.id !== rule.profile || profile.updated !== rule.version)
    throw new Error('This profile changed. Edit the rule to review the new version.');
  const block = loadBlockFile(profile.file);
  const refusal = writeRefusal(session.original, block);
  if (refusal) throw new Error(refusal);
  const next = importSettings(session.original, block, 'preserve');
  if (rule.automatic) {
    if (!profile.verified || profile.unit !== session.unit || session.productId !== profile.productId)
      throw new Error('Automatic writes require a profile saved from this controller after verification.');
    if (unsafeAutomatic(session.original, next))
      throw new Error('Device, interface or unknown settings differ. Use a review rule for this profile.');
  }
  return next;
}

const manualOnly = new Set(REGIONS.filter(r =>
  r.group === 'options' || r.group === 'ext' || r.group === 'unknown' || r.group === 'unused').map(r => r.start));

export function unsafeAutomatic(current: Uint8Array, next: Uint8Array) {
  return !!foreignSigns(current, next).length || changesByArea(current, next).some(r => manualOnly.has(r.start));
}

export type SwitchGuard = { busy: boolean; changed: boolean; disconnected: boolean; checked: boolean; lastAttempt: number };
export function needsReview(guard: SwitchGuard, now: number) {
  if (guard.disconnected || !guard.checked) return 'Check the controller first.';
  if (guard.changed) return 'Your current edits have been kept.';
  if (guard.busy) return 'The workspace was in use.';
  if (guard.lastAttempt && now - guard.lastAttempt < WRITE_INTERVAL) return 'A recent automatic write needs a two-minute cooldown.';
  return '';
}
