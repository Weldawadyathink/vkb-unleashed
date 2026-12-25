import { useState } from 'react';
import type { Editor } from '../App';
import { planSwitches, switchSetup } from '../core/switchAxes';
import { extDevice, inputType } from '../core/schema';
import { Issues, messageOf, Modal, Notice, Toggle } from './shared';

type Props = { ed: Editor; index: number };

export function SwitchAxes({ ed, index }: Props) {
  const [open, show] = useState(false);
  const d = extDevice(ed.block, index);
  if (d.type !== 13 && d.type !== 18) return null;
  return <>
    <button className="btn" onClick={() => show(true)}>{d.name} switch setup</button>
    {open && <SwitchSetup ed={ed} index={index} close={() => show(false)}/>}
  </>;
}

function SwitchSetup({ ed, index, close }: Props & { close: () => void }) {
  const { module, ports, choices, blocked } = switchSetup(ed.block, index);
  const [targets, set] = useState(() => ports.map(p => p.axis));
  const [disable, hide] = useState(false);
  const released = ports.some(p => p.axis !== null && !targets.includes(p.axis) && !choices[p.axis]?.reason);
  let plan: ReturnType<typeof planSwitches> | undefined, error = '';
  try { plan = planSwitches(ed.block, index, targets, disable); }
  catch (err) { error = messageOf(err); }
  return <Modal title={module.name + ' switch setup'} onClose={close}>
    <p>Module {index + 1} · {module.address}. Choose buttons or a virtual axis for each switch. The app keeps existing button assignments and calibration.</p>
    {module.type === 13 && <Notice>Match the lever detents and hardware mode to the SEM configuration. This tool changes the controller profile only.</Notice>}
    {!blocked && ports.map(({ name, axis }, i) => <label className="field" key={name}>
      <span>{name}<small>Current · {axis !== null ? 'Axis ' + (axis + 1) : 'Buttons'}</small></span>
      <select aria-label={name + ' switch mode'} value={targets[i] ?? ''} onChange={e => {
        const value = e.target.value;
        set(targets.map((v, j) => i === j ? (value ? Number(value) : null) : v));
      }}>
        <option value="">Buttons</option>
        {choices.map(c => <option key={c.i} value={c.i} disabled={c.i !== axis && !!c.reason}>
          Axis {c.i + 1} · {c.name}{c.reason ? ' · ' + c.reason : ''}
        </option>)}
      </select>
    </label>)}
    {released && <Toggle label="Disable and hide released axes that are not shared" checked={disable} set={hide}/>}
    {error && <Notice kind="warn">{error}</Notice>}
    {plan?.changed && <>
      <div>
        {ports.map((p, i) => {
          const a = targets[i];
          if (p.axis === a) return null;
          return <p key={p.name}><strong>{p.name}</strong> → {a === null ? 'Buttons' :
            'Enable axis ' + (a + 1) + ' · ' + choices[a].name + ' · ' + inputType(plan.next, a)}</p>;
        })}
      </div>
      <Issues list={plan.warnings}/>
      <p>After writing, calibrate the changed controls and check their travel in Input monitor. Confirm the sensor and output settings under Axes.</p>
    </>}
    <div className="row end">
      <button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!plan?.changed} onClick={() => {
        ed.edit(b => b.set(planSwitches(b, index, targets, disable).next), 'static', undefined, close);
      }}>Apply to draft</button>
    </div>
  </Modal>;
}
