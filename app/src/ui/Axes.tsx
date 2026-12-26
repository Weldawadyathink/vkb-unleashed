import { useMemo, useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import type { Editor } from '../App';
import { axisCount, CLASSIC_SIZE } from '../core/block';
import { axisWarnings, outputSettings, partner, sensorSettings, slots, zoneBase, zoneInfo, zoneNames, zoneSettings } from '../core/axes';
import { curveOn, curveSlot } from '../core/curve';
import { restoreRange } from '../core/device';
import { gripControls, gripLines, gripWarnings, type GripInput } from '../core/grip';
import { axisInfo, type LiveState } from '../core/input';
import { outputName } from '../core/outputs';
import { curveNumberAt, inputType, logicalAxisBase, physicalAxisBase, physicalAxisUnused, setBits } from '../core/schema';
import type { Transport } from '../core/protocol';
import { useTravel } from './useTravel';
import { DeadzoneTuner } from './DeadzoneTuner';
import { CurveEditor, CurveTools } from './CurveEditor';
import { Sections, SettingGroup, SettingRow, Settings } from './Settings';
import { Issues, Notice, range } from './shared';

const tabs = ['Outputs', 'Sensors', 'Response curves', 'Axis to buttons', 'Trigger & brake'];

function travel(b: Uint8Array, n: number, live: LiveState | null) {
  if (n > 7 || !live) return null;
  const info = axisInfo(b, n);
  return info.enabled ? Math.min(100, live.axes[n] * 100 / info.max) : null;
}

export function Axes({ ed, live, transport }: { ed: Editor; live: LiveState | null; transport?: Transport }) {
  const [tuning, setTuning] = useState(false);
  const [tab, show] = useState(ed.selection?.tab ?? 0), [output, select] = useState(ed.index ?? 0);
  const b = ed.block;
  const { travel: additional, paused, sources } = useTravel(tab === 0 ? transport : undefined, ed.original, true);
  const level = (i: number) => i < 8 ? travel(ed.original, i, live) :
    paused & (1 << i) ? null : additional[i]?.value ?? null;
  const available = slots.slice(0, axisCount(b));
  const sensorOf = (i: number) => axisInfo(b, i).sensor < available.length ? axisInfo(b, i).sensor : i;
  const [sensor, read] = useState(ed.selection?.record ?? sensorOf(output));
  const warnings = useMemo(() => axisWarnings(b), [b]);
  const isSource = tab === 1 || tab === 2;
  const index = isSource ? sensor : output, axis = axisInfo(b, output);
  const pickOutput = (i: number) => { select(i); read(sensorOf(i)); };
  const jump = (to: number) => {
    if (to === 3 && output > 7) pickOutput(0);
    if (isSource && to === 0 && axis.sensor !== sensor) {
      const n = available.find(i => axisInfo(b, i).sensor === sensor);
      if (n !== undefined) select(n);
    }
    if (tab === 0 && (to === 1 || to === 2)) read(sensorOf(output));
    show(to);
  };
  if (tab === 4) return <>
    <Sections names={tabs} label="Axis tools" selected={tab} select={jump}/>
    <p className="intro">Map the MCG folding trigger and brake lever to button lines. Choose a line below to edit its output. Turning off a position keeps the other line numbers in place.</p>
    <Issues list={gripWarnings(b)}/>
    <div className="settings-grid">
      <GripPanel ed={ed} live={live} input="trigger"/>
      <GripPanel ed={ed} live={live} input="brake"/>
    </div>
  </>;
  const value = level(output);
  const extra = output > 7 ? additional[output] : undefined;
  const name = isSource ? 'Sensor ' + (sensor + 1) + ' · ' + inputType(b, sensor) : 'Axis ' + (output + 1) + ' · ' + axis.name;
  const sourceUsers = available.filter(i => axisInfo(b, i).sensor === sensor && axisInfo(b, i).enabled);
  return <>
    <div className="spread">
      <Sections names={tabs} label="Axis tools" selected={tab} select={jump}/>
      {tab !== 3 && <small>{isSource ? 'Select a physical input' : 'Select a logical output'}</small>}
    </div>
    <div className="axis-slots module-list">
      {available.slice(0, tab === 3 ? 8 : available.length).map(i => {
        const a = axisInfo(b, i);
        const pct = isSource ? null : level(i);
        const slot = curveSlot(b, i);
        const title = isSource ? inputType(b, i) : a.name;
        const desc = isSource ? curveOn(b, i) && slot !== null ? 'Curve ' + (slot + 1) :
          physicalAxisUnused(b, i) ? 'Uncalibrated' : 'Curve off' : tab === 3 ? zoneNames[zoneInfo(b, i).mode] :
          !a.enabled ? 'Disabled' : a.visible ? 'Sensor ' + (a.sensor + 1) : 'Hidden';
        return <button key={i} onClick={() => isSource ? read(i) : pickOutput(i)} aria-pressed={index === i}
          aria-label={(isSource ? 'Sensor ' : 'Axis ') + (i + 1)} className={!isSource && !a.enabled ? 'inactive' : ''}>
          <small>{String(i + 1).padStart(2, '0')}</small>
          <b>{title}</b><small>{desc}</small>
          {pct !== null && <i style={{ width: pct + '%' }}/>}
        </button>;
      })}
    </div>
    <Issues list={warnings}/>
    <div className="spread">
      <div><h2>{name}</h2>
        {isSource ? <small>{sourceUsers.length ? 'Used by enabled outputs ' + sourceUsers.map(i => i + 1).join(', ') :
          'No enabled outputs use this sensor'}</small> :
          extra ? <small>Report {extra.report} · {extra.raw} · {extra.value.toFixed(1)}%{value === null && ' · Paused'}</small> :
          value !== null ? <small>Controller output · {live!.axes[output]} · {value.toFixed(1)}%</small> :
          output > 7 && <small>{sources?.[output] ? 'Waiting for report ' + sources[output] : 'No matching live channel'}</small>}
      </div>
      <div className="row">
        {tab === 0 && <button className="btn" onClick={() => setTuning(true)}>Tune deadzones</button>}
        {tab === 0 && axis.sensor < available.length && <>
          <button className="btn" onClick={() => jump(1)}>Sensor {axis.sensor + 1}<ArrowRight/></button>
          <button className="btn" onClick={() => jump(2)}>Tune response<ArrowRight/></button>
        </>}
        {tab === 1 && <button className="btn" onClick={() => ed.go('calibrate')}>Guided calibration<ArrowRight/></button>}
        {tab !== 2 && <button className="btn" onClick={() => ed.edit(d => {
          if (tab === 0) {
            restoreRange(d, ed.original, logicalAxisBase(output), 8);
            if (d.length !== CLASSIC_SIZE) d[curveNumberAt(output) + 1] = ed.original[curveNumberAt(output) + 1];
          } else if (tab === 1) {
            restoreRange(d, ed.original, physicalAxisBase(sensor), 8);
            if (d.length === CLASSIC_SIZE) return;
            restoreRange(d, ed.original, 0x790 + 4 * sensor, 4);
            const at = curveNumberAt(sensor);
            setBits(d, at, 0, 4, ed.original[at] & 15);
          } else restoreRange(d, ed.original, zoneBase(output), 2);
        }, 'static')}><RotateCcw/>Restore {['output', 'sensor', '', 'zones'][tab]}</button>}
      </div>
    </div>
    {tuning && <DeadzoneTuner ed={ed} output={output} transport={transport} close={() => setTuning(false)}/>}
    <div key={tab + '/' + index} className="settings-grid axis-edit">
      {tab === 0 && <Output ed={ed} n={output} select={pickOutput}/>}
      {tab === 1 && <Sensor ed={ed} n={sensor}/>}
      {tab === 2 && <>
        <section className="panel">
          <h3>Response · sensor {sensor + 1}</h3>
          <CurveEditor ed={ed} n={sensor} full/>
        </section>
        <CurveTools ed={ed} n={sensor}/>
      </>}
      {tab === 3 && <Zones ed={ed} n={output} pct={value}/>}
    </div>
  </>;
}

function Output({ ed, n, select }: { ed: Editor; n: number; select: (i: number) => void }) {
  const { main, deadzones, motion, combine } = outputSettings(ed.block, n);
  const primary = partner(ed.block, n);
  return <>
    <SettingGroup title="Output to the PC" ed={ed} fields={main}/>
    <div>
      <section className="panel">
        <h3>Deadzones</h3>
        {primary !== null && primary < axisCount(ed.block) && <button className="link" onClick={() => select(primary)}>Adjust shared deadzone on axis {primary + 1} →</button>}
        <Settings ed={ed} fields={deadzones}/>
      </section>
      <SettingGroup title="Combine axes" ed={ed} fields={combine}/>
    </div>
    <SettingGroup title="Relative mode and fixed value" ed={ed} fields={motion}/>
  </>;
}

function Sensor({ ed, n }: { ed: Editor; n: number }) {
  const { main, filter, trim, calibration } = sensorSettings(n);
  return <>
    <div>
      <SettingGroup title="Sensor properties" ed={ed} fields={main}/>
      <SettingGroup title="Filtering" ed={ed} fields={filter}/>
    </div>
    <div>
      <SettingGroup title="Trim and virtual inputs" ed={ed} fields={ed.block.length === CLASSIC_SIZE ? trim.slice(0, 2) : trim}/>
      <details className="panel">
        <summary>Manual calibration values</summary>
        <Notice kind="warn">Use values measured on this unit. Incorrect gains or offsets can leave an axis stuck at an endpoint.</Notice>
        <Settings ed={ed} fields={calibration}/>
      </details>
    </div>
  </>;
}

const descriptions = [
  'Choose a conversion to activate virtual buttons from axis travel.',
  'Pulse a button as the axis crosses a boundary.',
  'Use a pair of buttons to distinguish opposite directions at a boundary.',
  'Hold one button while the axis stays in its zone.',
  'Activate one button at the top of travel.',
  'Activate one button at the bottom of travel.',
  'Use separate buttons at the two ends of travel.',
];
function Zones({ ed, n, pct }: { ed: Editor; n: number; pct: number | null }) {
  const z = zoneInfo(ed.block, n);
  const active = pct === null || z.mode !== 3 ? -1 : Math.min(z.count - 1, Math.floor(pct * z.count / 100));
  return <>
    <SettingGroup title="Axis conversion" caption={descriptions[z.mode]} fields={zoneSettings(ed.block, n)} ed={ed}/>
    <section className="panel">
      <h3>Virtual buttons</h3>
      {!z.length && <p className="dim">Conversion is off for this slot.</p>}
      {z.mode === 3 && <>
        <div className="zone-preview">
          {range(z.count).map(i => <span key={i} className={i === active ? 'on' : ''}>{z.first + i}</span>)}
        </div>
        <small>Preview uses even zones and the current controller output. Hysteresis affects the actual switching point.</small>
      </>}
      <div className="zone-routes">{range(z.length).map(i => {
        const line = z.first + i;
        return <button className="row" disabled={line > 128} key={line} onClick={() => ed.go('buttons', line - 1)}>
          <b>Line {line}</b>
          <span>{line > 128 ? 'Outside range' : outputName(ed.block, line - 1)}</span>
          <ArrowRight size={14}/>
        </button>;
      })}</div>
    </section>
  </>;
}

function GripPanel({ ed, live, input }: { ed: Editor; live: LiveState | null; input: GripInput }) {
  const { enable, fields, thresholds, axis, start, size, supported } = gripControls(ed.block, input);
  const isTrigger = input === 'trigger';
  const active = !!enable.read(ed.block);
  if (!supported) return <Notice>This firmware predates the {input} settings.</Notice>;
  return <section className="panel">
    <div className="spread"><h3>{isTrigger ? 'Folding trigger' : 'Brake lever'}</h3>
      <button className="btn ghost" onClick={() => ed.edit(d => restoreRange(d, ed.original, start, size), 'static')}>
        <RotateCcw/>Restore {input}</button></div>
    <SettingRow ed={ed} def={enable}/>
    <p className="dim">{isTrigger ? 'Safe is folded forward. Armed is down. Fire 1 and Fire 2 can switch during travel.' :
      'The first line follows the lever threshold. The next two are for the ends of travel.'}</p>
    <Settings ed={ed} fields={fields}/>
    {thresholds.map(def => {
      const value = def.read(ed.block);
      return <div key={def.label} className="grip-threshold">
        <SettingRow ed={ed} def={def}/>
        <input type="range" min={def.min} max={def.max} value={value} aria-label={def.label + ' slider'}
          onChange={e => ed.edit(d => def.write(d, +e.target.value), 'static', 'setting/' + def.key)}/>
      </div>;
    })}
    <div className="zone-routes">{gripLines(ed.block, input).map(route =>
      <button type="button" className="row" key={route.line} disabled={!route.active || route.line > 128}
        onClick={() => ed.go('buttons', route.line - 1)}>
        <b>{route.line} · {route.label}</b>
        {route.active && live?.lines.has(route.line) && <i className="pill ok">On</i>}
        <span>{!route.active ? 'Off' : route.line > 128 ? 'Outside range' : outputName(ed.block, route.line - 1)}</span>
        <ArrowRight size={14}/>
      </button>)}</div>
    {!active && <p className="dim">Enable the {input} to use these assignments.</p>}
    {!!axis.length && <details><summary>Axis settings</summary>
      <p className="dim">Keep the default axis and calibration unless you know the sensor layout of this grip.</p>
      <Settings ed={ed} fields={axis}/>
    </details>}
  </section>;
}
