import { useEffect, useRef, useState } from 'react';
import { Minimize2 } from 'lucide-react';
import { messageOf } from './shared';

/** The menu uses the same shutdown handler as the visible Stop button.
 * Callers finish any pending output and send a neutral report before exit. */
export function Background({ stop }: { stop?: () => void }) {
  const [error, warn] = useState('');
  const current = useRef(stop);
  current.current = stop;
  const link = !!stop;
  useEffect(() => {
    if (link) return window.unleashed?.onStopLink?.(() => current.current?.());
  }, [link]);
  const background = window.unleashed?.background;
  if (!background) return null;
  return <>
    <button className="btn" type="button" onClick={() => {
      warn('');
      void background().catch(e => warn(messageOf(e)));
    }}><Minimize2/>Run in background</button>
    {error && <small role="alert">{error}</small>}
  </>;
}
