import { useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import type { Editor } from '../App';
import { hex } from '../core/bytes';
import { restoreRange } from '../core/device';
import { matrixSettings, spiSettings, systemAddress } from '../core/ports';
import { moduleBase, moduleSettings, moduleSlot, moduleSummary, moduleWarnings, portWarnings,
  registerMask, serialSettings, swapModules } from '../core/modules';
import { flag } from '../core/settings';
import { Issues, range } from './shared';
import { SettingGroup, SettingRow, Settings } from './Settings';
import { SwitchAxes } from './SwitchAxes';

export function Modules({ ed }: { ed: Editor }) {
  const [index, select] = useState(0);
  const list = range(8).map(i => moduleSummary(ed.block, i)), current = list[index];
  const { connection, resources } = moduleSettings(index);
  const at = moduleBase(index), record = ed.block.subarray(at, at + 16);
  const edited = record.some((v, i) => v !== ed.original[at + i]);
  const move = (n: number) => {
    const target = index + n;
    ed.edit(d => swapModules(d, index, target), 'static', undefined, () => select(target));
  };
  return <>
    <div className="module-list">{list.map(m =>
      <button key={m.index} aria-pressed={m.index === index} aria-label={'Module ' + (m.index + 1) + ' ' + (m.type ? m.name : 'Empty')}
        onClick={() => select(m.index)}>
        <small>{String(m.index + 1).padStart(2, '0')}</small>
        <b>{m.type ? m.name : 'Empty'}</b>
        <small>{m.type ? m.bus + ' · ' + m.address : 'Unassigned'}</small>
      </button>)}</div>
    <Issues list={moduleWarnings(ed.block)}/>
    <div className="spread">
      <div><h2>Module {index + 1} · {current.name}</h2>
        {current.type !== 0 && <small>{current.count ? 'Lines ' + current.start + '–' + current.end : 'No lines'} · {current.axes} axes · {current.leds} LEDs</small>}
      </div>
      <div className="row">
        <SwitchAxes ed={ed} index={index}/>
        <button className="icon-btn" disabled={!index} aria-label="Move module left" onClick={() => move(-1)}><ArrowLeft/></button>
        <button className="icon-btn" disabled={index === 7} aria-label="Move module right" onClick={() => move(1)}><ArrowRight/></button>
        <button className="btn" disabled={!edited} onClick={() => ed.edit(d => restoreRange(d, ed.original, at, 16))}><RotateCcw/>Reset slot</button>
      </div>
    </div>
    <div className="settings-grid" key={index}>
      <section className="panel">
        <h3>Connection</h3>
        <Settings ed={ed} fields={connection}/>
        {!current.type && <p className="dim">Select a matching module type to use this slot. Disabling a module keeps the other settings here.</p>}
        <div className="binary-summary"><code>{hex(record.subarray(0, 8))}</code><code>{hex(record.subarray(8))}</code></div>
      </section>
      <section className="panel">
        <h3>Resource allocation</h3>
        <Settings ed={ed} fields={resources}/>
        {current.type !== 0 && current.count > 0 && <button className="link" onClick={() => ed.go('buttons', current.start - 1)}>Inspect line {current.start} →</button>}
      </section>
      <section className="panel">
        <h3>Axis bindings</h3>
        <p className="dim">Roles depend on the attached module. Slots can also carry module-specific register data.</p>
        <div className="slot-list">
          {range(8).map(i => {
            const [role, axis] = moduleSlot(index, i);
            return <div key={i}><SettingRow ed={ed} def={role}/><SettingRow ed={ed} def={axis} disabled={!role.read(ed.block)}/></div>;
          })}
        </div>
      </section>
    </div>
    <p className="intro">Configure only the modules you have connected. Changing the first grip can also change the USB product ID and game bindings.</p>
  </>;
}

export function Ports({ ed }: { ed: Editor }) {
  const b = ed.block, mask = registerMask(b);
  return <>
    <p className="intro">These settings control physical buses. A mismatched mode or speed may disconnect a grip or module. Save a profile before editing.</p>
    <Issues list={portWarnings(b)}/>
    <div className="settings-grid">
      <section className="panel">
        <h3>Serial ports</h3>
        {range(3).map(i => {
          const fields = serialSettings(i), mode = fields[0].read(b);
          return <div className="port-group" key={i}>
            <Settings ed={ed} fields={mode > 0 && mode < 3 ? fields : fields.slice(0, 1)}/>
            {mode > 2 && <small>Special bus mode is preserved.</small>}
          </div>;
        })}
      </section>
      <SettingGroup ed={ed} title="Serial peripherals" fields={spiSettings(b)}/>
      <section className="panel">
        <h3>Button matrix</h3>
        <Settings ed={ed} fields={matrixSettings}/>
        <h3>Register mask <code>0x{mask.toString(16).padStart(4, '0')}</code></h3>
        <p className="dim">Each register covers eight input lines. The mask applies in external register modes.</p>
        <div className="bit-grid">{range(16).map(n => {
          const def = flag('Register ' + (n + 1), 0x20, n);
          return <button key={n} title={'Lines ' + (8 * n + 1) + '–' + (8 * n + 8)}
            aria-label={def.label} aria-pressed={!!def.read(b)} onClick={() => ed.edit(d => def.write(d, 1 - def.read(d)), 'static')}>{n + 1}</button>;
        })}</div>
        <h3>Controller address</h3>
        <Settings ed={ed} fields={systemAddress}/>
      </section>
    </div>
  </>;
}
