import { useRef, useState } from 'react';
import { Download, FileUp, Save } from 'lucide-react';
import { openLinkBindings, readLinkBindings, unavailableBindings, writeLinkBindings } from '../core/linkIni';
import { modifiers, type KeyBinding } from '../core/modifiers';
import { download, type Session } from '../session';
import { messageOf, Modal, Notice } from './shared';

const keyFor = (s: Session) => 'vkb-unleashed:modifiers:' + s.source + ':' + s.unit;
export function initialBindings(session: Session): KeyBinding[] {
  try {
    const saved = session.unit && localStorage.getItem(keyFor(session));
    if (saved) return readLinkBindings(saved);
  } catch { /* Keep keys off if local storage is unavailable or invalid. */ }
  return [{ key: 'Off', index: 0 }, { key: 'Off', index: 1 }];
}

export function LinkBindings({ session, bindings, mask, apply, notify }: {
  session: Session; bindings: KeyBinding[]; mask: number; apply: (bindings: KeyBinding[]) => void; notify: (text: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, reading] = useState(false);
  const [error, warn] = useState('');
  const [preview, show] = useState<KeyBinding[]>();
  const missing = preview && unavailableBindings(preview, mask);
  function save(local: boolean) {
    warn('');
    try {
      const ini = writeLinkBindings(bindings);
      if (local && session.unit) {
        localStorage.setItem(keyFor(session), ini);
        notify('Saved keyboard bindings for this controller on this computer.');
      } else download('VKB-Link-bindings.ini', new TextEncoder().encode(ini), 'text/plain');
    } catch (e) { warn(messageOf(e)); }
  }
  return <>
    <div className="row">
      {session.unit && <button className="btn" onClick={() => save(true)}><Save/>Save bindings</button>}
      <button className="btn" disabled={busy} onClick={() => input.current?.click()}><FileUp/>Open VKB-Link.ini</button>
      <input hidden ref={input} type="file" accept=".ini" aria-label="Choose VKB-Link bindings" onChange={async e => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (!file) return;
        reading(true); warn('');
        try { show(await openLinkBindings(file)); }
        catch (e) { warn(messageOf(e)); }
        finally { reading(false); }
      }}/>
      <button className="btn" onClick={() => save(false)}><Download/>Export bindings</button>
    </div>
    {error && <Notice kind="warn">{error}</Notice>}
    {preview && <Modal title="Review VKB-Link bindings" onClose={() => show(undefined)}>
      <p>Replace both keyboard bindings for this session. Other INI settings are ignored.</p>
      {preview.map(({ key, index }, i) => <p key={i}>Key {i + 1} · <b>{key}{key !== 'Off' && ' → ' + modifiers[index]}</b></p>)}
      {missing && missing.length > 0 && <Notice kind="warn">Disabled in this profile · {missing.join(', ')}. Change the binding or enable the modifier before starting.</Notice>}
      <p className="dim">Your controller settings stay unchanged. The link stays off.</p>
      <div className="actions">
        <button className="btn" onClick={() => show(undefined)}>Cancel</button>
        <button className="btn primary" onClick={() => { apply(preview); show(undefined); }}>Use bindings</button>
      </div>
    </Modal>}
  </>;
}
