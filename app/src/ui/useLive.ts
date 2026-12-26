import { useEffect, useRef, useState } from 'react';
import { ReportMonitor, sameEditorReport, type LiveState } from '../core/input';
import type { Session } from '../session';

export function useLive(session: Session | null, reset = 0, mode: 'editor' | 'buttons' | 'detailed' = 'editor') {
  const [state, setState] = useState<LiveState | null>(null);
  const t = session?.transport;
  useEffect(() => {
    setState(null);
    if (!t?.onInput) return;
    const monitor = new ReportMonitor();
    const detailed = mode === 'detailed';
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
        if (sameEditorReport(id, prev, data, mode === 'buttons')) return;
      }
      monitor.accept(id, data);
      if (!frame && monitor.reports && (detailed || monitor.joystickCount)) frame = requestAnimationFrame(draw);
    });
    return () => { off(); cancelAnimationFrame(frame); };
  }, [t, reset, mode]);
  return state;
}

export function Follow({ session, select }: { session: Session; select: (line: number) => void }) {
  const live = useLive(session, 0, 'buttons');
  const event = live?.monitor.lastPress;
  const last = useRef(0);
  useEffect(() => {
    if (!event || last.current === event.n) return;
    last.current = event.n;
    select(event.control);
  }, [event, select]);
  return null;
}
