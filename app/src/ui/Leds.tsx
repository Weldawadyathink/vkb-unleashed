import { useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Editor } from '../App';
import { CLASSIC_SIZE, firmwareWord } from '../core/block';
import { hex } from '../core/bytes';
import { restoreRange } from '../core/device';
import type { LiveState } from '../core/input';
import {
  createGauge, gaugeAt, gaugeSettings, ledFrame, lightingSettings,
  rgbValue, setRgb, type Lamp,
} from '../core/lighting';
import { LampTest } from './LampTest';
import { exclusive, pendingOperation, type Session } from '../session';
import type { DeviceActions } from './operations';
import { ChannelGrid, LedRules, Preview } from './LedRules';
import { RecordClipboard } from './RecordClipboard';
import { Color } from './Color';
import { Sections, Settings } from './Settings';
import { Modal, Notice, range } from './shared';

type Testing = { session: Session; actions: DeviceActions };
type View = Testing & { ed: Editor; live: LiveState | null };

export function Leds(props: View) {
  const classic = props.ed.block.length === CLASSIC_SIZE;
  const tools = [
    { name: 'Event rules', id: 'rules' },
    ...classic ? [] : [{ name: 'Axis indicators', id: 'gauges' }],
    { name: 'Hardware', id: 'hardware' },
    { name: 'Test lights', id: 'test' },
  ];
  const [tab, select] = useState(0);
  const [test, preview] = useState<Lamp>();
  return <>
    <div className="spread">
      <Sections names={tools.map(t => t.name)} label="Lighting tools" selected={tab} select={select}/>
      {tab === 0 && <small>Higher rule numbers take priority on the same LED.</small>}
    </div>
    {tab === 0 && <LedRules ed={props.ed} live={props.live} test={props.session.transport ? preview : undefined}
      openLine={index => props.ed.go('buttons', index)}
      clipboard={(index, select) => <RecordClipboard area="leds" ed={props.ed} index={index} select={select}/>}/>}
    {tools[tab].id === 'gauges' && <Gauges ed={props.ed}/>}
    {tools[tab].id === 'hardware' && (classic ? <ChannelGrid ed={props.ed}/> : <Hardware ed={props.ed}/>)}
    {tools[tab].id === 'test' && <LampTest block={props.ed.block}
      send={props.session.transport ? (lights, done) => send(props, lights, done) : undefined}/>}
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
    const issue = pendingOperation(session);
    if (issue) throw new Error(issue);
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
    <ChannelGrid ed={ed}/>
  </div>;
}
