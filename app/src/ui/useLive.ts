import { useEffect, useState } from 'react';
import { ReportMonitor, type LiveState } from '../core/input';
import type { Session } from '../session';

export function useLive(session: Session | null, reset = 0, detailed = false) {
  const [state, setState] = useState<LiveState | null>(null);
  const t = session?.transport;
  useEffect(() => {
    setState(null);
    if (!t?.onInput) return;
    const monitor = new ReportMonitor();
    let frame = 0, last = -Infinity;
    function draw(time: number) {
      if (time - last < 30) { frame = requestAnimationFrame(draw); return; }
      last = time; frame = 0;
      setState(monitor.snapshot());
    }
    const off = t.onInput((id, data) => {
      if (!detailed) {
        if (id !== 1 && id !== 12) return;
        const prev = monitor.packets.get(id)?.bytes;
        if (prev?.length === data.length && prev.every((v, i) => v === data[i])) return;
      }
      monitor.accept(id, data);
      if (!frame && monitor.reports && (detailed || monitor.joystickCount)) frame = requestAnimationFrame(draw);
    });
    return () => { off(); cancelAnimationFrame(frame); };
  }, [t, reset, detailed]);
  return state;
}
