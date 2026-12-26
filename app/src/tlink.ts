import { linkFrame, LinkStream, linkUnsupported, validateLink, type LinkConfig } from './core/link';
import { withLinkSlots } from './linkSlots';
import { exclusive, preflight, type Progress, type Session } from './session';

type Active = (stream: LinkStream, signal: AbortSignal) => Promise<string | undefined>;

export function runLink(session: Session, config: LinkConfig, progress: Progress, active: Active) {
  return exclusive(session, () => withLinkSlots(session, undefined, async slots => {
    const settings = validateLink(config);
    const refusal = linkUnsupported(session.original, session.transport, session.capability?.tLink);
    if (refusal) throw new Error(refusal);
    progress('Checking the target controller…');
    const { stick, assertCurrent } = await preflight(session);
    slots.throwIfAborted();
    assertCurrent();
    const target = stick.transport;
    const send = (frame: Uint8Array) => target.sendLink!(frame);
    const fault = new AbortController();
    const stream = new LinkStream(settings, send, err => fault.abort(err));
    const stop = () => stream.fail(slots.reason);
    slots.addEventListener('abort', stop);
    const background = typeof window !== 'undefined' && window.unleashed?.linkActive;
    try {
      await send(linkFrame(settings, 0));
      slots.throwIfAborted();
      if (background) await background(true);
      slots.throwIfAborted();
      const reason = await active(stream, fault.signal);
      if (fault.signal.aborted) throw fault.signal.reason;
      if (reason) throw new Error(reason);
    } finally {
      progress('Releasing virtual buttons…');
      try {
        await stream.close();
      } catch {
        throw new Error('Could not confirm the final release report. Reconnect the target before using its virtual buttons.');
      } finally {
        slots.removeEventListener('abort', stop);
        if (background) await background(false);
      }
    }
  }));
}
