import { useState } from 'react';
import { activeRestriction } from '../core/activeSlot';
import { WebHidTransport } from '../core/webhid';
import { pidText } from '../core/zlink';
import { pendingOperation, type Session } from '../session';
import type { OpenWorkspace } from './WorkspaceList';

function sourceProblem(entry: OpenWorkspace) {
  const { session, busy, armed, profileChanged, gone } = entry;
  if (gone || !session.transport || session.transport instanceof WebHidTransport && !session.transport.connected)
    return 'Reconnect the source controller.';
  if (busy) return 'Wait for the source operation to finish.';
  if (armed) return 'Stop game detection on the source before linking.';
  if (profileChanged) return 'Review or discard the source profile changes before linking.';
  if (session.checked?.ok === false) return 'Check the source controller before linking.';
  return pendingOperation(session) || activeRestriction(session.transport);
}

/** Borrow by workspace number. The owning workspace keeps the USB handle,
 * its disconnect listener and undo history across link setup and teardown. */
export function useLinkSource(target: Session, entries: OpenWorkspace[], allowDemo: boolean) {
  const [id, select] = useState<number>();
  const choices = entries.filter(({ session }) => target.unit && session.unit && target.unit !== session.unit &&
    target.source === session.source && (session.source === 'device' || allowDemo && session.source === 'demo'));
  const selected = choices.find(row => row.id === id);
  const problem = selected ? sourceProblem(selected) : '';
  function open(device: HIDDevice) {
    const entry = choices.find(({ session }) => session.transport instanceof WebHidTransport && session.transport.device === device);
    if (!entry) return false;
    const error = sourceProblem(entry);
    if (error) throw new Error(error);
    select(entry.id);
    return true;
  }
  return { choices, selected, problem, select, open };
}

export function LinkSources({ source, clear, disabled }: {
  source: ReturnType<typeof useLinkSource>; clear: () => void; disabled?: boolean;
}) {
  if (!source.choices.length) return null;
  return <div className="link-sources">
    <h4>Open workspaces</h4>
    {source.choices.map(entry => {
      const { session, id } = entry;
      const reason = sourceProblem(entry);
      return <div key={id}>
        <button className="btn" disabled={disabled || !!reason}
          onClick={() => { clear(); source.select(id); }}>
          Use #{id} · {session.name}{session.productId ? ' · ' + pidText(session.productId) : ''}
        </button>
        {reason && <p className="dim">{reason}</p>}
      </div>;
    })}
  </div>;
}
