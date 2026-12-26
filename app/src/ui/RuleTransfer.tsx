import { useSlotLabel } from './useProfileNames';
import { useState } from 'react';
import type { SlotReview } from '../gameSlots';
import { sameConfig, type Session } from '../session';
import { switchRefusal } from '../slots';
import { Diff } from './Diff';
import type { Games } from './Games';
import { RuleFiles } from './RuleFiles';

export function RuleTransfer({ games, session, close }: {
  games: Games; session: Session; close: (message?: string) => void;
}) {
  const label = useSlotLabel(session.capability);
  const [reviews, review] = useState(new Map<number, SlotReview>());
  return <RuleFiles games={games} session={session} close={close} reviews={reviews} reset={() => review(new Map())}
    refusal={n => switchRefusal(session, n)}
    title={n => 'Slot ' + n + (label(n) ? ' · ' + label(n) : '')}
    checks={(slots, busy) => slots.map(n => {
      const checked = reviews.get(n);
      return <div key={n}>
        {checked ? <details open>
          <summary>Slot {n} · Differences from the primary profile</summary>
          {sameConfig(checked.block, session.original) ? <p>Matches the primary profile.</p> :
            <Diff session={session} before={session.original} after={checked.block}/>}
        </details> : <button className="btn" disabled={busy}
          onClick={() => games.review(n, result => review(old => new Map(old).set(n, result)))}>Verify slot {n}</button>}
      </div>;
    })}/>;
}
