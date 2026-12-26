import { useState } from 'react';
import { ArrowRight, Plus, Usb } from 'lucide-react';
import { firmwareText, formatName, profileSizes, type ProfileSize } from '../core/block';
import type { Hand } from '../core/gladiatorPair';
import { Modal, Notice } from './shared';
import type { OpenWorkspace } from './WorkspaceList';

export type GripFormat = ProfileSize | 'auto';
type Props = {
  entries: OpenWorkspace[];
  preferred?: Partial<Record<Hand, number>>;
  initial: GripFormat;
  busy: string;
  error: string;
  choose: (hand: Hand, id: number) => void;
  read: (format: GripFormat) => void;
  open: (left: number, right: number) => void;
  close: () => void;
};
const hands = ['left', 'right'] as const;
const label = { left: 'Left', right: 'Right' };

export default function ConnectGrips({ entries, preferred, initial, busy, error, choose, read, open, close }: Props) {
  const [format, setFormat] = useState(initial);
  const sticks = hands.map(hand => {
    const all = entries.filter(e => e.session.source === 'device' && e.gladiator?.hand === hand);
    const options = all.filter(e => !e.gone);
    const current = options.find(e => e.id === preferred?.[hand]) ?? options[0];
    return { hand, options, current, disconnected: all.length > 0 && !current };
  });
  const [left, right] = sticks.map(s => s.current);
  const complete = !!left && !!right;
  const pending = !!busy || sticks.some(s => s.current?.busy);
  return <Modal title="Connect two Gladiators" onClose={close} locked={!!busy}>
    <p>Choose one Space Combat stick at a time, in either order. Each profile identifies its grip. Reading keeps the controller settings intact.</p>
    <div className="connect-grips">{sticks.map(({ hand, options, current, disconnected }) =>
      <section key={hand} aria-label={label[hand] + ' grip'}>
        <h3>{label[hand]}</h3>
        {current ? <>
          {options.length > 1 ? <select aria-label={label[hand] + ' controller'} value={current.id} disabled={!!busy}
            onChange={e => choose(hand, Number(e.target.value))}>
            {options.map(e => <option key={e.id} value={e.id}>#{e.id} · {e.session.name}</option>)}
          </select> : <b>#{current.id} · {current.session.name}</b>}
          <small>Firmware {firmwareText(current.session.original)} · {formatName(current.session.original.length)}
            {current.profileChanged && ' · Draft edits'}{current.busy && ' · Busy'}</small>
        </> : disconnected ? <span>Disconnected. Reconnect from the open workspace or close it before reading this stick again.</span> :
          <span>Waiting for a {hand} grip</span>}
      </section>)}</div>
    {!complete && <label className="ifield"><span>Next USB format</span>
      <select value={format} disabled={!!busy} onChange={e => setFormat(e.target.value === 'auto' ? 'auto' : Number(e.target.value) as ProfileSize)}>
        {profileSizes.map(n => <option key={n} value={n}>{formatName(n)} · {n} bytes</option>)}
        {(window.unleashed?.usbStrings || 'usb' in navigator) && <option value="auto">Detect from USB</option>}
      </select>
    </label>}
    {!complete && <p className="dim">XT2 is the usual EVO format. For older firmware, match the size of a known profile. Connected sticks stay open when you close this dialog.</p>}
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="actions">
      <button className="btn" onClick={close} disabled={!!busy}>Close</button>
      {complete ? <button className="btn primary" disabled={pending} onClick={() => open(left.id, right.id)}>
        Open in Dual Gladiators<ArrowRight/></button> :
        <button className="btn primary" disabled={!!busy} onClick={() => read(format)}>
          {left || right ? <Plus/> : <Usb/>}{busy || (left ? 'Choose right stick' : right ? 'Choose left stick' : 'Choose first stick')}
        </button>}
    </div>
  </Modal>;
}
