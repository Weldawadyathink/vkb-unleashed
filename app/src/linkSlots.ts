import { BLOCK_SIZE, firmwareWord } from './core/block';
import { reportedSlot } from './core/input';
import type { Session } from './session';

/** Subscribe before either USB preflight, including on a source opened
 * directly by Z-Link. Keep the first change even if the slot switches
 * straight back to zero. Never interpret the tail on older formats. */
export async function withLinkSlots<T>(target: Session, source: Session | undefined,
  run: (signal: AbortSignal) => Promise<T>) {
  const change = new AbortController();
  const detach: (() => void)[] = [];
  function watch(session: Session, role: string) {
    if (session.original.length !== BLOCK_SIZE || firmwareWord(session.original) <= 0x219e) return;
    const off = session.transport?.onInput?.((id, data) => {
      if (id !== 1 || change.signal.aborted) return;
      const slot = reportedSlot(data);
      if (slot) change.abort(new Error(role + ' reported slot ' + slot +
        '. Return to slot 0 and check the active profile before linking again.'));
    });
    if (off) detach.push(off);
  }
  try {
    watch(target, 'Target');
    if (source) watch(source, 'Source');
    change.signal.throwIfAborted();
    return await run(change.signal);
  } finally {
    for (const off of detach) off();
  }
}
