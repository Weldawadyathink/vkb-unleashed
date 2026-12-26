import { useEffect, useRef } from 'react';
import { Redo2, Undo2 } from 'lucide-react';
import { redo, undo, type History } from '../core/draft';

export type Step = (action: (h: History) => History) => void;

export function HistoryButtons({ history, step }: { history: History; step: Step }) {
  return <div className="history">
    <button className="icon-btn" title="Undo (Ctrl/⌘ Z)" aria-label="Undo" disabled={!history.past.length} onClick={() => step(undo)}><Undo2/></button>
    <button className="icon-btn" title="Redo (Ctrl/⌘ Shift Z)" aria-label="Redo" disabled={!history.future.length} onClick={() => step(redo)}><Redo2/></button>
  </div>;
}

export function useEditorKeys(options: { guard: boolean; save: () => void; step: Step; busy?: boolean; escape?: () => void }) {
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    if (!options.guard) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [options.guard]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const { escape, save, step, busy } = latest.current;
      if (e.key === 'Escape') escape?.();
      if (busy || document.querySelector('dialog[open]') || !(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); save(); return; }
      if (e.target instanceof HTMLElement && e.target.matches('input:not([type=checkbox]):not([type=radio]),textarea,[contenteditable]')) return;
      if (k === 'z' || k === 'y') {
        e.preventDefault();
        step(k === 'y' || e.shiftKey ? redo : undo);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
}
