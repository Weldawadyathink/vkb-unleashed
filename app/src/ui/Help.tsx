import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';
import { Modal } from './shared';
import { ToolBoundary } from './ToolBoundary';

const Handbook = lazy(() => import('./Handbook'));

export function useHelpKey(enabled: boolean, open: () => void) {
  const action = useRef(open);
  action.current = open;
  useEffect(() => {
    if (!enabled) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'F1' || event.repeat || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey ||
        event.shiftKey || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      action.current();
    };
    window.addEventListener('keydown', key);
    const off = window.unleashed?.onHelp?.(() => {
      if (!document.querySelector('dialog[open]')) action.current();
    });
    return () => { window.removeEventListener('keydown', key); off?.(); };
  }, [enabled]);
}

export function Help({ close, start = 'START' }: { close: () => void; start?: string }) {
  return <Modal title="Help" onClose={close} wide>
    <ToolBoundary><Suspense fallback={<p role="status">Opening help…</p>}>
      <Handbook start={start}/>
    </Suspense></ToolBoundary>
  </Modal>;
}

// Standalone tools do not have the workspace sidebar.
export function HelpButton({ start, disabled = false }: { start: string; disabled?: boolean }) {
  const [open, show] = useState(false);
  useHelpKey(!disabled && !open, () => show(true));
  return <>
    <button className="icon-btn" type="button" title="Help (F1)" aria-label="Help" disabled={disabled} onClick={() => show(true)}>
      <CircleHelp/>
    </button>
    {open && createPortal(<Help close={() => show(false)} start={start}/>, document.body)}
  </>;
}
