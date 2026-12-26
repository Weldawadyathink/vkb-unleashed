import { useSlotLabel } from './useProfileNames';
import { useState } from 'react';
import { Repeat } from 'lucide-react';
import { slotStatus } from '../core/activeSlot';
import { checkActiveSlot, switchRefusal, switchSlot, type SwitchMode } from '../slots';
import type { Session } from '../session';
import type { DeviceActions } from './operations';
import { Modal, Notice, range, Toggle } from './shared';

export function ActiveProfile({ session, actions }: { session: Session; actions: DeviceActions }) {
  const [desired, choose] = useState<number>();
  const [mode, select] = useState<SwitchMode>('temporary');
  const [confirmed, confirm] = useState(false);
  const info = session.capability;
  const status = slotStatus(session.transport);
  const active = status.uncertain ? undefined : status.reported;
  const problem = switchRefusal(session, desired ?? 0);
  const label = useSlotLabel(info);
  const name = (n: number) => 'Slot ' + n + ' · ' + (label(n) || (n ? 'Stored' : 'Primary'));
  const slots = range(8).filter(n => (info?.slots ?? 0) & (1 << n));
  function review(n: number) { select('temporary'); confirm(false); choose(n); }
  function run(slot: number) {
    choose(undefined);
    actions.run(progress => switchSlot(session, slot, mode, progress), sent => {
      actions.notify('Slot ' + slot + (sent ? ' confirmed by the live joystick report.' : ' was already active.'));
    });
  }
  return <section className="panel">
    <div className="spread">
      <h2>Running profile <span className={'pill ' + (active === undefined ? '' : 'ok')}>
        {active === undefined ? 'Unconfirmed' : 'Active slot ' + active}</span></h2>
      <button className="btn" onClick={() => actions.run(() => checkActiveSlot(session),
        n => actions.notify('The controller reports slot ' + n + '.'))}>Check active slot</button>
    </div>
    <p className="dim">Switch between stored profiles without uploading a configuration. The editor retains its draft. Return to slot 0 before changing controller settings.</p>
    {problem && <Notice>{problem}</Notice>}
    {slots.length > 0 && <div className="row">{slots.map(n => <button key={n} className="btn"
      aria-label={'Switch to slot ' + n} aria-pressed={active === n} disabled={!!switchRefusal(session, n)} onClick={() => review(n)}>
      <Repeat size={16}/>{name(n)}</button>)}</div>}
    {desired !== undefined && <Modal title={'Switch to slot ' + desired} onClose={() => choose(undefined)}>
      <p>{session.name} · {name(desired)}</p>
      <p className="dim">Choose how the firmware should activate the profile. Both commands are experimental.</p>
      <label className="field"><span>Switch mode</span>
        <select value={mode} onChange={e => { select(e.target.value as SwitchMode); confirm(false); }}>
          <option value="temporary">On the fly</option>
          <option value="active">Set active</option>
        </select></label>
      {mode === 'active' ? <Notice kind="warn">Set active may change the startup profile or restart the controller. Live confirmation cannot prove that the choice will persist after a restart.</Notice> :
        <Notice>Requests an immediate switch. Firmware behavior at restart can vary.</Notice>}
      {problem && <Notice kind="warn">{problem}</Notice>}
      <p>Check the stored profile’s bindings first. It can change live axes, buttons and keyboard output. Use this outside a running simulator.</p>
      <Toggle label={'I have checked this profile and want to activate slot ' + desired + '.'} checked={confirmed} set={confirm}/>
      <div className="actions">
        <button className="btn" onClick={() => choose(undefined)}>Cancel</button>
        <button className="btn risky" disabled={!confirmed || !!problem} onClick={() => run(desired)}>Activate slot {desired}</button>
      </div>
    </Modal>}
  </section>;
}
