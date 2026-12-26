import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { reportedSlot, ReportMonitor, sameEditorReport, type LiveState } from '../core/input';
import { extraOutputs } from '../core/extraOutputs';
import { reportFormats } from '../core/hidFields';
import type { Session } from '../session';

export function useLive(session: Pick<Session, 'transport'> | null, reset = 0, mode: 'editor' | 'buttons' | 'detailed' | 'v20' | 'pair' = 'editor',
  original?: Uint8Array, latest?: MutableRefObject<ReportMonitor | null>) {
  const [state, setState] = useState<LiveState | null>(null);
  const t = session?.transport;
  useEffect(() => {
    setState(null);
    if (!t?.onInput) return;
    const layout = t.inputLayout;
    const formats = layout?.collections && reportFormats(layout.collections);
    const additional = original ? extraOutputs(original, layout, formats) : undefined;
    let monitor = new ReportMonitor(formats, additional);
    // A snapshot command can run before the next frame. Keep it on the
    // current monitor even if the active slot changed twice in one frame.
    if (latest) latest.current = monitor;
    const detailed = mode === 'detailed';
    let frame = 0, last = -Infinity;
    function draw(time: number) {
      if (time - last < 30) { frame = requestAnimationFrame(draw); return; }
      last = time; frame = 0;
      setState(monitor.snapshot());
    }
    const off = t.onInput((id, data) => {
      if (!detailed) {
        if (id !== 1 && (id !== 12 || mode === 'pair')) return;
        if (mode === 'pair' && (data.length < 32 || data.length > 1024)) return;
        if (mode === 'v20' && (id === 1 ? data.length !== 63 : data.length < 16 || data.length > 63)) return;
        const prev = monitor.packets.get(id)?.bytes;
        if (sameEditorReport(id, prev, data, mode === 'buttons' || mode === 'v20')) return;
        // Do not carry a previous profile's contact edges or layer lights
        // past a running-slot change, even when both reports arrive in one frame.
        if ((mode === 'v20' || mode === 'pair') && id === 1 && prev &&
          (reportedSlot(prev) !== reportedSlot(data) || (prev.length >= 63 && prev[46] === 0xa5) !== (data.length >= 63 && data[46] === 0xa5))) {
          monitor = new ReportMonitor(formats, additional);
          if (latest) latest.current = monitor;
        }
      }
      monitor.accept(id, data);
      if (!frame && monitor.reports && (detailed || monitor.joystickCount)) frame = requestAnimationFrame(draw);
    });
    return () => {
      if (latest) latest.current = null;
      off();
      cancelAnimationFrame(frame);
    };
  }, [t, reset, mode, original, latest]);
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
