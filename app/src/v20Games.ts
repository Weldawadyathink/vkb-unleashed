import { hex } from './core/bytes';
import { firstGame, matcher, ruleName, validateRules, type GameRule, type SlotRule } from './core/games';
import { verifyRules } from './core/library';
import type { Capability } from './core/metadata';
import type { Transport } from './core/protocol';
import { ngDifferences } from './core/v20';
import { ngWritePlan } from './core/v20Areas';
import { ngReviewIssues } from './core/v20Review';
import type { NgRead } from './core/v20Usb';
import { queueGameAction } from './gameQueue';
import type { Progress } from './session';

export type V20GameRun = <T>(operation: (t: Transport, info: Capability, progress: Progress) => Promise<T>) => Promise<T>;
export type V20GameReview = Awaited<ReturnType<typeof reviewV20Games>>;

function automaticIssue(primary: Uint8Array, data: Uint8Array) {
  if (!ngDifferences(primary, data).length) return 'This slot returned the primary settings. Use slot 0 instead.';
  try {
    if (ngWritePlan(primary, data).global) return 'The shared controller settings differ between slots.';
  } catch { return 'The profile contains differences in protected or unknown fields. Switch it manually.'; }
  if (ngReviewIssues(primary, data).length) return 'Resolve the profile warnings before automatic activation.';
  return '';
}

export function slotRules(rules: GameRule[]) {
  const slots = validateRules(rules).filter((rule): rule is SlotRule => rule.slot !== undefined);
  if (rules.length !== slots.length) throw new Error('V20 game rules can only activate stored profiles.');
  return slots;
}

export async function reviewV20Games(read: NgRead, run: V20GameRun) {
  if (read.switchRefusal) throw new Error(read.switchRefusal);
  const copies = await run((t, info, progress) => read.backupAll(t, info, progress, 'games'));
  const primary = copies.find(p => !p.slot)?.data;
  if (!primary) throw new Error('The primary profile was not returned.');
  const original = await read.localMark(primary, 0);
  return Promise.all(copies.map(async ({ slot, data }) => {
    const mark = await read.localMark(data, slot);
    if (!original || !mark) throw new Error('This controller does not identify the stored profiles.');
    // A change to either side invalidates the user's comparison.
    const fingerprint = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(original + mark))), '');
    return { slot, data, primary, fingerprint, issue: slot ? automaticIssue(primary, data) : '' };
  }));
}

export function gameSlotIssue(review: V20GameReview, r: SlotRule) {
  const record = review.find(p => p.slot === r.slot);
  if (!record) return 'Slot ' + r.slot + ' is no longer occupied.';
  if (record.issue) return record.issue;
  return record.fingerprint !== r.fingerprint ? 'Slot ' + r.slot + ' or the primary changed. Review the rule again.' : '';
}

type Detector = Pick<NonNullable<Window['unleashed']>, 'watch' | 'running'>;
export async function watchV20Games(read: NgRead, run: V20GameRun, desktop: Detector, rules: SlotRule[],
  signal: AbortSignal, status: Progress, failure: (e: unknown) => void, pause?: () => void) {
  const ordered = slotRules(rules.map(r => ({ ...r })));
  const names = ordered.filter(r => r.enabled && r.game).map(r => r.game);
  if (!names.length) throw new Error('Enable at least one game first.');
  const unit = await read.gameKey();
  const checkRules = () => verifyRules(unit, ordered);
  await checkRules();
  const fresh = await reviewV20Games(read, run);
  for (const rule of ordered.filter(r => r.enabled)) {
    const issue = gameSlotIssue(fresh, rule);
    if (issue) throw new Error(ruleName(rule) + ' · ' + issue);
  }
  await checkRules();
  if (signal.aborted) return;
  const detect = matcher(ordered);
  let serial = 0, stopped = false;
  const fail = (error: unknown) => {
    if (stopped || signal.aborted) return;
    stopped = true;
    failure(error);
  };
  const off = desktop.watch(names, matches => {
    if (stopped || signal.aborted) return;
    if (!matches) return fail(new Error('Process detection stopped. Check the desktop permissions.'));
    const event = detect(matches);
    if (!event) return;
    const cycle = ++serial, rule = event.rule;
    if (!rule || rule.slot === undefined) { status('Waiting for a matching game.'); return; }
    const slot = rule.slot;
    const current = () => !signal.aborted && !stopped && cycle === serial;
    queueGameAction(async () => {
      if (!current()) return;
      await checkRules();
      if (!current()) return;
      const from = read.running;
      if (from === undefined) throw new Error('Check the active slot before resuming.');
      const reviewed = fresh.find(p => p.slot === slot);
      if (!reviewed) throw new Error('Review the stored profile again before switching.');
      const stillWanted = async () => {
        if (!current()) return false;
        const match = firstGame(ordered, await desktop.running(names));
        await checkRules();
        return current() && (rule.game ? match === rule : !match);
      };
      const active = await run((t, info, progress) => read.runningProfile(t, info, progress,
        { slot, from, mode: 'temporary' }, { reviewed, stillWanted }));
      if (current()) status(ruleName(rule) + ' · Active slot ' + active);
    }, fail);
  }, () => { stopped = true; pause?.(); });
  if (signal.aborted || stopped) off();
  else signal.addEventListener('abort', off, { once: true });
}
