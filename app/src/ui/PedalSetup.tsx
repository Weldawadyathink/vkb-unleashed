import { useMemo, useState } from 'react';
import { ArrowLeftRight, SlidersHorizontal } from 'lucide-react';
import { ExtraBars } from './ExtraBars';
import type { Session } from '../session';
import type { Editor } from '../App';
import { axisCount } from '../core/block';
import { axisInfo } from '../core/input';
import { linkLine, type LinkConfig } from '../core/link';
import { brakeLines, brakeModes, brakePairs, brakePreview, pedalDefaults, planPedals, type PedalSetup } from '../core/pedals';
import { inputType, physicalFunction } from '../core/schema';
import { Issues, messageOf, Modal, Notice, NumberField, range, SelectField, Toggle } from './shared';

const modeDetails = [
  'Both brakes engage while pressed. Passing the threshold releases one side.',
  'Like BrakeV with a deadzone as the input moves. The preview shows fully pressed and released states.',
  'Beyond the threshold, one side releases progressively as yaw increases.',
  'Yaw alone can apply one brake. Pressing the button applies both.',
];

export function PedalControls({ ed, config, route, session }: { session: Session; ed: Editor; config: LinkConfig; route: (line: number) => void }) {
  const [open, show] = useState(false);
  const brake = linkLine(config.register, config.routes[0].target);
  const precision = linkLine(config.register, config.routes[1].target);
  const storedBrakes = useMemo(() => brakePairs(session.original).flatMap(p => [p.minus, p.plus]).filter(n => n >= 8), [session.original]);
  const pairs = useMemo(() => brakePairs(ed.block).map(p => ({ ...p, lines: brakeLines(ed.block, p.drive) })), [ed.block]);
  return <section className="panel">
    <div className="spread">
      <div><h3>Differential brakes</h3>
        <p className="dim">Combine a button or an existing brake axis with the rudder to control two toe brakes.</p>
      </div>
      <button className="btn" onClick={() => show(true)}><SlidersHorizontal/>Set up brakes</button>
    </div>
    {pairs.map(p => <div className="row" key={p.minus + '-' + p.plus}>
      <span className="pill">{brakeModes[p.mode - 5]}</span>
      <span>Yaw {p.yaw + 1} · Input {p.drive + 1} · Outputs {p.minus + 1} and {p.plus + 1}</span>
      {p.lines.length ? p.lines.map(line => line === brake
        ? <span key={line} className="pill ok">Brake line {line}</span>
        : <button className="link" key={line} onClick={() => route(line)}>Route brake to line {line}</button>)
        : <small>{inputType(ed.block, p.drive)} input · no Auto + button</small>}
    </div>)}
    {storedBrakes.length > 0 && <ExtraBars session={session} channels={storedBrakes}/>}
    {pairs.some(p => p.lines.length) && !pairs.some(p => p.lines.includes(brake)) &&
      <p className="dim">The selected brake target on line {brake} does not control the detected pair in the draft.</p>}
    {open && <Setup ed={ed} brake={brake} precision={precision} close={() => show(false)}/>}
  </section>;
}

function Setup({ ed, brake, precision, close }: { ed: Editor; brake: number; precision: number; close: () => void }) {
  const b = ed.block;
  const [config, set] = useState(() => pedalDefaults(b, brake));
  const change = (fields: Partial<PedalSetup>) => set(s => ({ ...s, ...fields }));
  const axes = range(axisCount(b)).map(i => {
    const a = axisInfo(b, i);
    return (i + 1) + ' · ' + a.name + ' · ' + (a.enabled ? a.visible ? 'Active' : 'Hidden' : 'Off');
  });
  const sensors = range(8).map(i => (i + 1) + ' · ' + inputType(b, i) + (axisInfo(b, i).enabled ? ' · Active' : ''));
  let result, problem;
  try { result = planPedals(b, config); } catch (err) { problem = messageOf(err); }
  return <Modal title="Differential brake setup" onClose={close} wide>
    <p>Choose a centred yaw axis and two brake outputs. Existing pairs keep their inversion and deadzones.</p>
    <Toggle label="Use an existing brake axis" checked={!!config.axisInput}
      set={axisInput => change({ axisInput, precision: undefined })}/>
    <p className="dim">{config.axisInput
      ? 'Select a hidden, non-centred input such as a grip lever. Only the two output settings change. No button or T-Link session is needed.'
      : 'For a new pair, choose a spare Virtual sensor and two unused outputs. A button drives the brake input.'}</p>
    <div className="pedal-fields">
      <SelectField label="Yaw axis" value={config.yaw} set={yaw => change({ yaw })} choices={axes.slice(0, 8)}/>
      <SelectField label="Hidden input" value={config.drive} set={drive => change({ drive })} choices={sensors}/>
      <SelectField label="Minus brake" value={config.minus} set={minus => change({ minus })} choices={axes}/>
      <SelectField label="Plus brake" value={config.plus} set={plus => change({ plus })} choices={axes}/>
      <SelectField label="Brake mode" value={config.mode} set={mode => change({ mode })} choices={brakeModes} start={5}/>
      <NumberField label="Threshold (%)" value={config.threshold} set={threshold => change({ threshold })} min={0} max={100}/>
    </div>
    <div className="row">
      <button className="btn compact" onClick={() => change({ plus: config.minus, minus: config.plus })}><ArrowLeftRight/>Swap sides</button>
      <small>{modeDetails[config.mode - 5]}</small>
    </div>
    <Preview config={config} axes={axes}/>
    {!config.axisInput && <>
      <div className="pedal-fields">
        <NumberField label="Brake line" min={1} max={128} value={config.line} set={line => change({ line })}/>
        <Toggle label={'Switch yaw curve on precision line ' + precision} checked={config.precision !== undefined}
          set={on => change({ precision: on ? precision : undefined })}/>
      </div>
      <p className="dim">Line {config.line} · {ed.controls.get(config.line)?.name ?? physicalFunction(b, config.line - 1).kind} → Auto + on input {config.drive + 1}. A new brake uses a 64× trim multiplier. Check the yaw response curve separately.</p>
      {config.line !== brake && <Notice>The local T-Link route still sends to line {brake}. Choose the detected line after applying the draft if you want to use T-Link.</Notice>}
    </>}
    {problem && <Notice kind="warn">{problem}</Notice>}
    {result && <>
      <Issues list={result.warnings}/>
      {!result.changed ? <Notice kind="ok">The draft already matches this setup.</Notice> :
        <Notice>{result.detected ? 'Updates the existing brake pair.' : config.axisInput ? 'Enables two visible outputs with zero end deadzones for this input.' : 'Enables two visible, non-centred outputs with zero end deadzones and one hidden trim input.'} Check all uses of these axes and buttons before writing. Sensor calibration stays unchanged.</Notice>}
    </>}
    <div className="actions">
      <button className="btn" onClick={close}>Cancel</button>
      <button className="btn primary" disabled={!result?.changed} onClick={() => {
        ed.edit(next => next.set(planPedals(next, config).next), 'static', undefined, close);
      }}>Apply to draft</button>
    </div>
  </Modal>;
}

function Preview({ config, axes }: { config: PedalSetup; axes: string[] }) {
  const [yaw, turn] = useState(0);
  const [pressed, press] = useState(true);
  const values = brakePreview(config, yaw / 100, pressed);
  return <section className="pedal-preview" aria-label="Brake preview">
    <div className="spread">
      <strong>Preview</strong>
      <Toggle label={config.axisInput ? 'Brake fully applied' : 'Brake pressed'} checked={pressed} set={press}/>
      <button className="link" onClick={() => turn(0)}>Centre yaw</button>
    </div>
    <label>Yaw {yaw}%<input type="range" aria-label="Preview yaw" value={yaw} min={-100} max={100} onChange={e => turn(+e.target.value)}/></label>
    <div className="pedal-fields">
      {(['minus', 'plus'] as const).map(side => {
        const value = Math.round(100 * values[side]);
        return <div key={side}><div className="spread"><small>{axes[config[side]].split(' · ').slice(0, 2).join(' · ')}</small><b>{value}%</b></div>
          <div className="map-track"><i style={{ transform: 'scaleX(' + value / 100 + ')' }}/></div></div>;
      })}
    </div>
    <small>Illustration only. Check direction and response on the actual pedals.</small>
  </section>;
}
