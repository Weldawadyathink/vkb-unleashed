import { useState } from 'react';
import { Repeat } from 'lucide-react';
import type { NgActivation, NgRead } from '../core/v20Usb';
import { Modal, Notice, Toggle } from './shared';

export function V20Running({ name, read, observed, progress, error, lost, run, close }: {
  name: string; read: NgRead; observed?: number; progress: string; error: string; lost: boolean;
  run: (action?: NgActivation) => void; close: () => void;
}) {
  const [target, choose] = useState<number>();
  const [mode, select] = useState<NgActivation['mode']>('temporary');
  const [confirmed, accept] = useState(false);
  const busy = !!progress || lost;
  const label = (n: number) => 'Slot ' + n + ' · ' + read.profileName(n);
  const disabled = busy || observed === undefined || !!read.switchRefusal;
  function submit(action?: NgActivation) {
    accept(false); choose(undefined); select('temporary');
    run(action);
  }
  return <Modal title="Running V20 profile" locked={!!progress} onClose={close}>
    <div className="spread">
      <b>{name}</b>
      <span className={'pill ' + (observed === undefined ? '' : 'ok')}>{observed === undefined ? 'Unconfirmed' : 'Active slot ' + observed}</span>
    </div>
    <p>The draft stays on slot {read.slot}. Switching changes the controller’s live inputs and can activate keyboard or mouse actions. Return to slot 0 before writing settings.</p>
    {lost ? <Notice kind="warn">Controller disconnected. Read it again to check the running profile.</Notice> :
      <button className="btn" disabled={busy} onClick={() => submit()}>Check active slot</button>}
    {observed !== undefined && <p role="status">Last joystick report · {label(observed)}</p>}
    {progress && <p role="status">{progress}</p>}
    {error && <Notice kind="warn">{error}</Notice>}
    {read.switchRefusal && <Notice>{read.switchRefusal}</Notice>}
    <div className="row">{read.slots.map(n => <button key={n} className="btn" aria-label={'Switch to slot ' + n}
      disabled={disabled} aria-pressed={n === target} onClick={() => { choose(n); select('temporary'); accept(false); }}>
      <Repeat size={16}/>{label(n)}
    </button>)}</div>
    {target !== undefined && observed !== undefined && <>
      <label className="field"><span>Switch mode</span>
        <select value={mode} onChange={e => { select(e.target.value as NgActivation['mode']); accept(false); }}>
          <option value="temporary">On the fly</option><option value="active">Set active</option>
        </select>
      </label>
      <Notice kind="warn">Experimental. Review the stored bindings first and close any games.
        {mode === 'active' ? ' Set active can change the startup profile or restart the controller. Check again after restarting.' :
          ' On the fly requests an immediate switch. Persistence depends on the firmware.'}</Notice>
      <Toggle label={'I have checked this profile and want to activate slot ' + target + '.'} checked={confirmed} set={accept}/>
    </>}
    <div className="actions">
      <button className="btn" disabled={!!progress} onClick={close}>Done</button>
      {target !== undefined && observed !== undefined &&
        <button className="btn risky" disabled={disabled || !confirmed || (target === observed && mode === 'temporary')}
          onClick={() => submit({ slot: target, mode, from: observed })}>Activate slot {target}</button>}
    </div>
  </Modal>;
}
