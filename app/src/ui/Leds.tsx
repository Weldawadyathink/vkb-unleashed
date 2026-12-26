import { useState } from 'react';
import { Lightbulb, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Editor } from '../App';
import { firmwareWord } from '../core/block';
import { hex } from '../core/bytes';
import { restoreRange } from '../core/device';
import type { LiveState } from '../core/input';
import {
  createGauge, gaugeAt, gaugeSettings, ledFrame, lightingSettings,
  rgbValue, setRgb, type Lamp,
} from '../core/lighting';
import { LED_COLOR_MODES, LED_MODES } from '../core/schema';
import { flag } from '../core/settings';
import { exclusive, type Session } from '../session';
import type { DeviceActions } from './operations';
import { LedRules, Preview } from './LedRules';
import { RecordClipboard } from './RecordClipboard';
import { Color } from './Color';
import { Sections, Settings } from './Settings';
import { Modal, Notice, NumberField, range, SelectField } from './shared';

type Testing = { session: Session; actions: DeviceActions };
type View = Testing & { ed: Editor; live: LiveState | null };

export function Leds(props: View) {
  const [tab, select] = useState(0);
  const [test, preview] = useState<Lamp>();
  return <>
    <div className="spread">
      <Sections names={['Event rules', 'Axis indicators', 'Hardware', 'Test lights']} label="Lighting tools" selected={tab} select={select}/>
      {tab === 0 && <small>Higher rule numbers take priority on the same LED.</small>}
    </div>
    {tab === 0 && <LedRules ed={props.ed} live={props.live} test={props.session.transport ? preview : undefined}
      clipboard={(index, select) => <RecordClipboard area="leds" ed={props.ed} index={index} select={select}/>}/>}
    {tab === 1 && <Gauges ed={props.ed}/>}
    {tab === 2 && <Hardware ed={props.ed}/>}
    {tab === 3 && <LampTest {...props}/>}
    {test && <Modal title={'Test LED ' + test.led} onClose={() => preview(undefined)}>
      <Preview lamp={test} b={props.ed.block}/>
      <Notice>This sends only the selected lighting effect. Profile changes stay in the editor. The controller may ignore its saved rules for this LED until you reconnect or restart.</Notice>
      <div className="actions">
        <button className="btn" onClick={() => preview(undefined)}>Cancel</button>
        <button className="btn primary" onClick={() => { preview(undefined); send(props, [test]); }}>Send light test</button>
      </div>
    </Modal>}
  </>;
}

function send({ session, actions }: Testing, lights: Lamp[], done?: () => void) {
  actions.run(progress => exclusive(session, async () => {
    progress('Sending LED test…');
    await session.transport!.send(ledFrame(lights, firmwareWord(session.original)));
  }), () => {
    done?.();
    actions.notify(session.source === 'demo' ? 'LED test sent to the simulator.' :
      'LED test sent. Reconnect or restart to restore saved rules.');
  });
}

function Gauges({ ed }: { ed: Editor }) {
  const [n, select] = useState(0);
  const at = gaugeAt(n), fields = gaugeSettings(n), b = ed.block;
  const bytes = b.subarray(at, at + 12), empty = bytes.every(v => v === 0);
  const names = ['Downward', 'Center', 'Upward', 'Over limit'];
  return <>
    <div className="spread">
      <Sections names={range(4).map(i => 'Indicator ' + (i + 1))} selected={n} select={select} label="Linear indicator"/>
      <div className="row">
        <button className="btn" disabled={!bytes.some((v, j) => ed.original[at + j] !== v)} onClick={() => ed.edit(d => restoreRange(d, ed.original, at, 12))}><RotateCcw/>Reset</button>
        <button className="btn" disabled={empty} onClick={() => ed.edit(d => d.fill(0, at, at + 12), 'static')}><Trash2/>Clear</button>
      </div>
    </div>
    {empty ? <section className="panel">
      <h3>Assign an LED strip</h3>
      <p>Show axis travel on a serial LED strip. Each of the four indicators can have its own source, center zone, limit and colors.</p>
      <div className="row"><button className="btn" onClick={() => ed.edit(d => createGauge(d, n), 'static')}><Plus/>Set up indicator</button></div>
    </section> : <div className="settings-grid" key={n}>
      <section className="panel">
        <h3>Axis indicator {n + 1}</h3>
        <Settings ed={ed} fields={fields}/>
        <div className="binary-summary"><code>{hex(bytes)}</code></div>
      </section>
      {[0, 2].map(start => <section className="panel" key={start}>
        {[start, start + 1].map(j => <Color name={names[j]} key={j} value={rgbValue(b, at, 5 + 9 * j)}
          set={v => ed.edit(d => setRgb(d, at, 5 + 9 * j, v), 'static', 'gauge-' + n + '-' + j)}/>)}
      </section>)}
    </div>}
  </>;
}

function Hardware({ ed }: { ed: Editor }) {
  return <div className="settings-grid">
    <section className="panel">
      <h3>Serial LEDs</h3>
      <Settings ed={ed} fields={lightingSettings}/>
      <p className="dim">Match the LED chain on your hardware. Configure its port and starting address under <button className="link" onClick={() => ed.go('device', 5)}>Ports</button> and <button className="link" onClick={() => ed.go('device', 4)}>Modules</button>.</p>
    </section>
    <section className="panel">
      <h3>Base LED channels</h3>
      <p className="dim">Enable channels present on each base light. Higher LED numbers use all three channels.</p>
      <table className="channel-grid">
        <thead><tr><th>LED</th><th colSpan={3}>Color 1</th><th colSpan={3}>Color 2</th></tr></thead>
        <tbody>{range(8).map(i => <tr key={i}><th scope="row">{i}</th>
          {range(6).map(j => {
            const name = ['Red', 'Green', 'Blue'][j % 3];
            const def = flag('LED ' + i + ' color ' + (j < 3 ? 1 : 2) + ' ' + name, 0x3b0 + i, j);
            return <td key={j}><label className={'channel-' + j % 3}>{name[0]}
              <input type="checkbox" aria-label={def.label} checked={!!def.read(ed.block)}
                onChange={e => ed.edit(d => def.write(d, +e.target.checked), 'static')}/></label></td>;
          })}</tr>)}</tbody>
      </table>
    </section>
  </div>;
}

function LampTest({ ed, session, actions }: View) {
  const [lamp, set] = useState<Lamp>({ led: 10, c1: [0, 4, 3], c2: [0, 0, 6], mode: 1, colorMode: 0 });
  const [count, length] = useState(1);
  const [sent, remember] = useState<Lamp[]>([]);
  const change = (patch: Partial<Lamp>) => set(prev => ({ ...prev, ...patch }));
  const preview = (off = false) => {
    const lights = off ? sent.map(s => ({ ...s, mode: 0 })) : range(count).map(i => ({ ...lamp, led: lamp.led + i }));
    send({ session, actions }, lights, () => remember(off ? [] : lights));
  };
  return <>
    <Notice>Tests are temporary and do not edit your profile. Tested LEDs may ignore their saved rules until the controller restarts. Blinking modes can flash rapidly.</Notice>
    <div className="settings-grid">
      <section className="panel">
        <h3>Temporary light test</h3>
        <Preview b={ed.block} lamp={lamp}/>
        <NumberField label="First LED" min={0} max={127} value={lamp.led} set={led => { change({ led }); length(Math.min(count, 128 - led)); }}/>
        <NumberField label="LED count" min={1} max={Math.min(30, 128 - lamp.led)} value={count} set={length}/>
        <SelectField label="Light mode" value={lamp.mode} set={mode => change({ mode })} choices={LED_MODES.slice(0, 6)}/>
        <SelectField label="Color mode" value={lamp.colorMode} set={colorMode => change({ colorMode })} choices={LED_COLOR_MODES.slice(0, 7)}/>
        <div className="row">
          <button className="btn primary" disabled={!session.transport} onClick={() => preview()}><Lightbulb/>Send test</button>
          <button className="btn" disabled={!sent.length} onClick={() => preview(true)}>Turn off last test</button>
        </div>
        {!session.transport && <p className="dim">Open a controller to send test colors.</p>}
        {!!sent.length && <p className="dim">Last test · {sent.map(l => l.led).join(', ')}</p>}
      </section>
      <section className="panel">
        {(['c1', 'c2'] as const).map((key, n) => <Color key={key} name={'Color ' + (n + 1)} value={lamp[key]} set={v => change({ [key]: v })}/>)}
      </section>
    </div>
  </>;
}
