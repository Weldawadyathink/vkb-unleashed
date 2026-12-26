import { useMemo, useRef, useState } from 'react';
import { Download, FileUp } from 'lucide-react';
import { MAX_RULES, forGame } from '../core/games';
import { listProfiles } from '../core/library';
import { copyRules, exportRules, matchRules, type Match } from '../core/ruleTransfer';
import type { SlotReview } from '../gameSlots';
import { download, sameConfig, type Session } from '../session';
import { switchRefusal } from '../slots';
import { Diff } from './Diff';
import type { Games } from './Games';
import { messageOf, Modal, Notice, Toggle } from './shared';

export function RuleTransfer({ games, session, close }: {
  games: Games; session: Session; close: (message?: string) => void;
}) {
  const [loading, wait] = useState(false);
  const [error, warn] = useState('');
  const [items, list] = useState<Match[]>([]);
  const [selected, select] = useState(new Set<Match>());
  const [reviews, review] = useState(new Map<number, SlotReview>());
  const file = useRef<HTMLInputElement>(null);
  const busy = loading || games.working;
  const count = selected.size;
  const capacity = MAX_RULES - games.rules.length;
  const run = async (job: () => Promise<void>) => {
    if (busy) return;
    warn(''); wait(true);
    try { await job(); }
    catch (e) { warn(messageOf(e)); }
    finally { wait(false); }
  };
  const write = () => run(async () => {
    const data = await exportRules(games.rules, await listProfiles());
    download('vkb-game-rules.json', data, 'application/json');
  });
  const read = (source: File) => run(async () => {
    list([]); select(new Set()); review(new Map());
    const matches = await matchRules(source, await listProfiles(), games.rules);
    list(matches);
  });
  const profileErrors = useMemo(() => {
    const problems = new Map<string, string>();
    for (const { profile: p, template: t } of items) {
      if (!p || problems.has(p.id)) continue;
      try {
        forGame(session, p, { game: t.game, enabled: false, automatic: false, profile: p.id, version: p.updated });
        problems.set(p.id, '');
      } catch (e) { problems.set(p.id, messageOf(e)); }
    }
    return problems;
  }, [items, session, session.original, session.unit]);
  const issue = ({ conflict, profile: p, template: t }: Match) => {
    if (conflict) return 'Already assigned here';
    if (t.type === 'slot') return switchRefusal(session, t.slot) || (reviews.has(t.slot) ? '' : 'Verify this slot below');
    return p ? profileErrors.get(p.id) : 'Transfer the matching library profile first';
  };
  const marked = items.filter(item => selected.has(item));
  const valid = !!count && count <= capacity && !marked.some(issue);
  const slots = new Set<number>();
  for (const { template, conflict } of items)
    if (!conflict && template.type === 'slot' && !switchRefusal(session, template.slot)) slots.add(template.slot);
  const save = () => run(async () => {
    if (!valid) return;
    const next = copyRules(games.rules, marked, reviews);
    if (await games.save(next))
      close('Added ' + count + (count === 1 ? ' disabled rule.' : ' disabled rules.') + ' Check each assignment before enabling it.');
  });
  return <Modal title="Transfer game rules" onClose={() => close()} locked={busy} wide>
    <p>The JSON lists executable names, library profile names and checksums, and onboard slot numbers. Keep it private. Move the profiles separately using <b>Profile library → Transfer library</b>.</p>
    <div className="row">
      <button className="btn" disabled={busy || !games.rules.length} onClick={write}><Download/>Export rules</button>
      <input hidden aria-label="Choose game rules file" type="file" accept=".json" ref={file} onChange={e => {
        const chosen = e.currentTarget.files?.[0]; e.currentTarget.value = '';
        if (chosen) void read(chosen);
      }}/>
      <button className="btn" disabled={busy} onClick={() => file.current?.click()}><FileUp/>Open rules file</button>
    </div>
    {loading && <p role="status">Checking assignments…</p>}
    {(error || games.error) && <Notice kind="warn">{error || games.error}</Notice>}
    {!!items.length && <>
      <Notice>Choose rules to add after your existing rules. All copies start disabled. Library rules require review before writing. Slot rules need a fresh check on this device.</Notice>
      <div className="transfer-list">
        {items.map(item => {
          const t = item.template, problem = issue(item);
          const label = t.type === 'slot' ? 'Slot ' + t.slot + (session.capability?.profiles[t.slot] ? ' · ' + session.capability.profiles[t.slot] : '')
            : t.name + (item.profile && item.profile.name !== t.name ? ' → ' + item.profile.name : '');
          return <Toggle key={t.game} checked={selected.has(item)} disabled={busy || !!problem}
            set={on => {
              const next = new Set(selected);
              if (on) next.add(item);
              else next.delete(item);
              select(next);
            }}
            label={<span><b>{t.game || 'When games close'}</b>
              <small>{label} · {problem || (t.type === 'slot' ? 'Reviewed on this device' : 'Exact profile match')}</small></span>}/>;
        })}
      </div>
      {[...slots].map(n => {
        const checked = reviews.get(n);
        return <div key={n}>
          {checked ? <details open>
            <summary>Slot {n} · Differences from the primary profile</summary>
            {sameConfig(checked.block, session.original) ? <p>Matches the primary profile.</p> :
              <Diff session={session} before={session.original} after={checked.block}/>}
          </details> : <button className="btn" disabled={busy}
            onClick={() => games.review(n, result => review(old => new Map(old).set(n, result)))}>Verify slot {n}</button>}
        </div>;
      })}
      {count > capacity && <Notice kind="warn">There is room for {capacity} more rules on this controller.</Notice>}
      <div className="spread">
        <small>{count} of {items.length} selected</small>
        <button className="btn primary" disabled={busy || !valid} onClick={save}>Import disabled rules</button>
      </div>
    </>}
  </Modal>;
}
