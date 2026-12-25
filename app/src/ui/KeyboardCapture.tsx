import { useEffect, useRef, useState } from 'react';
import { Keyboard } from 'lucide-react';
import { keyName, MODS, modifierIndex, usageForKey } from '../core/outputs';
import { Modal, Notice } from './shared';

export function KeyboardCapture({ apply }: { apply: (usage: number, mods: number) => void }) {
  const [open, show] = useState(false);
  return <>
    <button className="btn" onClick={() => show(true)}><Keyboard/>Capture shortcut</button>
    {open && <Capture close={() => show(false)} apply={(key, mods) => { show(false); apply(key, mods); }}/>}
  </>;
}

function Capture({ close, apply }: { close: () => void; apply: (usage: number, mods: number) => void }) {
  const [captured, set] = useState<{ key: number; mods: number }>();
  const [error, warn] = useState('');
  const heldKeys = useRef(0);
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { close(); return; }
      if (e.code === 'Tab') return;
      if (captured && e.code === 'Enter') return;
      e.preventDefault(); e.stopImmediatePropagation();
      const mod = modifierIndex(e.code);
      if (mod >= 0) {
        if (e.type === 'keydown') heldKeys.current |= 1 << mod;
        else heldKeys.current &= ~(1 << mod);
      } else if (e.type === 'keydown' && !e.repeat) {
        const usage = usageForKey(e.code);
        if (!usage) { warn('Unsupported key. Choose a key in the output menu.'); return; }
        // A modifier can already be held when the dialog opens.
        const held = heldKeys.current;
        const fallback = [e.ctrlKey, e.shiftKey, e.altKey, e.metaKey].reduce((value, down, n) =>
          down && !(held & (17 << n)) ? value | (1 << n) : value, 0);
        warn(''); set({ key: usage, mods: held | fallback });
      }
    };
    const release = () => { heldKeys.current = 0; };
    window.addEventListener('keydown', listen, true); window.addEventListener('keyup', listen, true);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', listen, true); window.removeEventListener('keyup', listen, true);
      window.removeEventListener('blur', release);
    };
  }, [captured, close]);
  return <Modal title="Capture shortcut" onClose={close}>
    <p>Press a key with any modifiers. Select Tab, Escape or system-reserved shortcuts manually in the output menu.</p>
    {captured && <h2>{[...MODS.filter((_, i) => captured.mods & 1 << i), keyName(captured.key)].join(' + ')}</h2>}
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="actions"><button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!captured} onClick={() => captured && apply(captured.key, captured.mods)}>Use shortcut</button>
    </div>
  </Modal>;
}
