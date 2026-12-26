import { useState } from 'react';
import { gripLabel, premium, standard, twoEncoders, type GladiatorParts } from '../core/gladiator';
import type { Session } from '../session';
import { Modal, Notice, Toggle } from './shared';

export function GladiatorSetup({ session, set, disabled }: {
  session: Session; set: (parts: GladiatorParts) => boolean; disabled?: boolean;
}) {
  const [open, show] = useState(false);
  const parts = session.layout?.gladiator ?? premium;
  const [draft, edit] = useState(parts);
  const [temporary, failed] = useState(false);
  const inferred = twoEncoders(session.original) ? 'NXT' : 'NXT EVO';
  return <>
    <button className="btn" disabled={disabled} onClick={() => { edit(parts); show(true); }}
      aria-label="Grip and base" aria-haspopup="dialog">Grip &amp; base · {gripLabel(parts)}</button>
    {open && <Modal title="Grip and base" onClose={() => show(false)}>
      <div className="gladiator-parts">
        <p><b>{session.name}</b> · Match the diagrams to the controls fitted to this stick. These choices leave the profile and calibration unchanged.</p>
        <label className="ifield"><span>Base controls</span>
          <select value={draft.base} onChange={e => edit({ ...draft, base: e.target.value as GladiatorParts['base'] })}>
            <option value="auto">From profile · {inferred}</option>
            <option value="evo">NXT EVO · switch + encoder</option>
            <option value="nxt">Original NXT · two encoders</option>
          </select>
        </label>
        <p className="dim">The EVO has one rotary encoder and a spring-loaded switch. Two encoder assignments on lines 1–4 suggest an original NXT. Choose the physical base if your assignments differ.</p>
        <div className="row">
          <b>Space Combat grip</b>
          {[standard, premium].map(preset => <button key={gripLabel(preset)}
            className={gripLabel(draft) === gripLabel(preset) ? 'btn primary' : 'btn'}
            aria-pressed={gripLabel(draft) === gripLabel(preset)} onClick={() => edit({ ...preset, base: draft.base })}>
            {gripLabel(preset)}
          </button>)}
        </div>
        <label className="ifield"><span>A1 control</span>
          <select value={draft.mini ? 'mini' : 'hat'} onChange={e => edit({ ...draft, mini: e.target.value === 'mini' })}>
            <option value="mini">Analogue mini-stick</option><option value="hat">Four-way hat with push</option>
          </select>
        </label>
        <label className="ifield"><span>C1 control</span>
          <select value={draft.thumbHat ? 'hat' : 'button'} onChange={e => edit({ ...draft, thumbHat: e.target.value === 'hat' })}>
            <option value="hat">Four-way hat with push</option><option value="button">Thumb button</option>
          </select>
        </label>
        <Toggle label="Rapid-fire trigger fitted" checked={draft.rapid} set={rapid => edit({ ...draft, rapid })}/>
        <p className="dim">Grip inserts are not detected automatically. The outline is a reference. Control labels, contact shortcuts and illustrated binding sheets follow this selection. Choose <b>All controls</b> to see spare lines.</p>
        <p className="dim">{session.unit ? 'Saved locally for this controller only.' : 'Applies to this file workspace until you close it.'}</p>
        <div className="actions">
          <button className="btn" onClick={() => show(false)}>Cancel</button>
          <button className="btn primary" onClick={() => { failed(!set(draft)); show(false); }}>Use this layout</button>
        </div>
      </div>
    </Modal>}
    {temporary && <Notice kind="warn">Local storage is unavailable. The layout will last until you close this workspace.</Notice>}
  </>;
}
