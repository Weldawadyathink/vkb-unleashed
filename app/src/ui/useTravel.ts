import { useEffect, useState } from 'react';
import { OutputRange } from '../core/deadzones';
import type { Transport } from '../core/protocol';
import { quickTravel } from '../core/quickSetup';

type Reading = ReturnType<typeof quickTravel>;
export function useTravel(transport: Transport | undefined, original: Uint8Array, extraOnly = false) {
  const [reset, begin] = useState(0);
  const [travel, draw] = useState<Reading>([]);
  const [paused, pause] = useState(0);
  const [sources, setSources] = useState<Uint8Array>();
  useEffect(() => {
    draw([]); pause(0); setSources(undefined);
    if (!transport?.onInput) return;
    const range = new OutputRange(original, transport.inputLayout);
    if (extraOnly && !range.hasExtra) return;
    if (range.hasExtra) setSources(range.source);
    let raf = 0, lastDraw = -Infinity, stopped = 0;
    const render = (now: number) => {
      if (now - lastDraw < 40) { raf = requestAnimationFrame(render); return; }
      lastDraw = now; raf = 0;
      draw(quickTravel(original, range));
    };
    const checkPause = (now: number) => {
      const mask = range.stale(now);
      if (mask !== stopped) { stopped = mask; pause(mask); }
    };
    // Sample every complete report, cap rendering at 25 frames per second.
    // A busy primary joystick must not keep a stopped second report alive.
    const off = transport.onInput((id, bytes) => {
      if (extraOnly && id === 1) return;
      const now = performance.now();
      if (range.sample(id, bytes, now) && !raf) raf = requestAnimationFrame(render);
      if (stopped & (id === 1 ? 0xff : 0xff00)) checkPause(now);
    });
    const timer = setInterval(() => checkPause(performance.now()), 500);
    return () => { clearInterval(timer); cancelAnimationFrame(raf); off(); };
  }, [transport, original, reset, extraOnly]);
  return { travel, paused, sources, clear: () => begin(n => n + 1) };
}
