import { useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import type { Editor } from '../App';
import { NG_PAIR } from '../core/block';
import { hex } from '../core/bytes';
import { restoreRange } from '../core/device';
import { chainSettings, matrixSettings, ngSystemAddress, spiSettings, systemAddress } from '../core/ports';
import { moduleBase, moduleSettings, moduleSize, moduleSlot, moduleSummary, moduleWarnings, portWarnings,
  registerMask, registerMaskAt, serialSettings, swapModules } from '../core/modules';
import { flag } from '../core/settings';
import { Issues, range } from './shared';
import { SettingGroup, SettingRow, Settings } from './Settings';
import { SwitchAxes } from './SwitchAxes';

type Editable = Pick<Editor, 'block' | 'original' | 'edit'>;

export function Modules({ ed, initial = 0 }: { initial?: number; ed: Editor | (Editable & { contact: (i: number) => void }) }) {
  const ng = 'contact' in ed;
  const [index, select] = useState(initial);
  const list = range(8).map(i => moduleSummary(ed.block, i)), current = list[index];
  const { connection, resources } = moduleSettings(index, ed.block);
  const at = moduleBase(index, ed.block), size = moduleSize(ed.block), record = ed.block.subarray(at, at + size);
  const edited = record.some((v, i) => v !== ed.original[at + i]);
  const move = (n: number) => {
    const target = index + n;
    ed.edit(d => swapModules(d, index, target), 'static', undefined, () => select(target));
  };
  return <>
    {ng && <p className="intro">These modules share one controller record across all slots. Check the bus addresses, port modes and register assignments before changing them.</p>}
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
        {!ng && <>
          <SwitchAxes ed={ed} index={index}/>
          <button className="icon-btn" disabled={!index} aria-label="Move module left" onClick={() => move(-1)}><ArrowLeft/></button>
          <button className="icon-btn" disabled={index === 7} aria-label="Move module right" onClick={() => move(1)}><ArrowRight/></button>
        </>}
        <button className="btn" disabled={!edited} onClick={() => ed.edit(d => restoreRange(d, ed.original, at, size))}><RotateCcw/>Reset slot</button>
      </div>
    </div>
    <div className="settings-grid" key={index}>
      <section className="panel">
        <h3>Connection</h3>
        <Settings ed={ed} fields={connection}/>
        {!current.type && <p className="dim">Select a matching module type to use this slot. Disabling a module keeps the other settings here.</p>}
        <div className="binary-summary"><code>{hex(record.subarray(0, 8))}</code><code>{hex(record.subarray(8, 16))}</code>
          {ng && <code>{hex(record.subarray(16))}</code>}</div>
      </section>
      <section className="panel">
        <h3>Resource allocation</h3>
        <Settings ed={ed} fields={resources}/>
        {current.type !== 0 && current.count > 0 && <button className="link" onClick={() => ng ? ed.contact(current.start - 1) : ed.go('buttons', current.start - 1)}>Inspect line {current.start} →</button>}
      </section>
      <section className="panel">
        <h3>Axis bindings</h3>
        <p className="dim">Roles depend on the attached module. Slots can also carry module-specific register data.</p>
        <div className={'slot-list' + (ng ? ' ng-slots' : '')}>
          <div aria-hidden="true"><span>Slot</span><span>Role</span><span>Axis</span>{ng && <span>Invert</span>}</div>
          {range(8).map(i => {
            const [role, axis, invert] = moduleSlot(index, i, ed.block);
            return <div key={i}>
              <b>{i + 1}</b>
              <SettingRow ed={ed} def={role}/>
              <SettingRow ed={ed} def={axis} disabled={!role.read(ed.block)}/>
              {invert && <SettingRow ed={ed} def={invert} disabled={!role.read(ed.block)}/>}
            </div>;
          })}
        </div>
      </section>
    </div>
    <p className="intro">Configure only the modules you have connected. Changing the first grip can also change the USB product ID and game bindings.</p>
  </>;
}

export function Ports({ ed }: { ed: Editable }) {
  const b = ed.block, mask = registerMask(b), ng = b.length === NG_PAIR;
  return <>
    <p className="intro">{ng && 'These settings are shared across profiles. '}These settings control physical buses. A mismatched mode or speed may disconnect a grip or module. Save a profile before editing.</p>
    <Issues list={portWarnings(b)}/>
    <div className="settings-grid">
      <section className="panel">
        <h3>Serial ports</h3>
        {range(3).map(i => {
          const fields = serialSettings(i, b), mode = fields[0].read(b);
          return <div className="port-group" key={i}>
            <Settings ed={ed} fields={mode > 0 && mode < 3 ? fields : fields.slice(0, 1)}/>
            {mode > 2 && <small>Special bus mode is preserved.</small>}
          </div>;
        })}
      </section>
      <SettingGroup ed={ed} title="Serial peripherals" fields={spiSettings(b)}/>
      {ng && <SettingGroup ed={ed} title="LED chain" fields={chainSettings(true)}/>}
      <section className="panel">
        <h3>Button matrix</h3>
        <Settings ed={ed} fields={matrixSettings}/>
        <h3>Register mask <code>0x{mask.toString(16).padStart(4, '0')}</code></h3>
        <p className="dim">Each register covers eight input lines. The mask applies in external register modes.</p>
        <div className="bit-grid">{range(16).map(n => {
          const def = flag('Register ' + (n + 1), registerMaskAt(b), n);
          return <button key={n} title={'Lines ' + (8 * n + 1) + '–' + (8 * n + 8)}
            aria-label={def.label} aria-pressed={!!def.read(b)} onClick={() => ed.edit(d => def.write(d, 1 - def.read(d)), 'static')}>{n + 1}</button>;
        })}</div>
        <h3>Controller address</h3>
        <Settings ed={ed} fields={ng ? ngSystemAddress : systemAddress}/>
      </section>
    </div>
  </>;
}
