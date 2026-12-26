import { useState } from 'react';
import { Lightbulb } from 'lucide-react';
import type { Lamp } from '../core/lighting';
import { LED_COLOR_MODES, LED_MODES } from '../core/schema';
import { Color } from './Color';
import { Preview } from './LedRules';
import { Notice, NumberField, range, SelectField } from './shared';

export function LampTest({ block, send, initial, disabled }: {
  block: Uint8Array; initial?: Lamp; disabled?: boolean;
  send?: (lights: Lamp[], done: () => void) => void;
}) {
  const [lamp, set] = useState<Lamp>(initial ?? { led: 10, c1: [0, 4, 3], c2: [0, 0, 6], mode: 1, colorMode: 0 });
  const [count, length] = useState(1);
  const [sent, remember] = useState<Lamp[]>([]);
  const change = (patch: Partial<Lamp>) => set(prev => ({ ...prev, ...patch }));
  const preview = (off = false) => {
    const lights = off ? sent.map(s => ({ ...s, mode: 0 })) : range(count).map(i => ({ ...lamp, led: lamp.led + i }));
    if (!send || disabled) return;
    send(lights, () => remember(off ? [] : lights));
  };
  return <>
    <Notice>Tests are temporary and do not edit your profile. Tested LEDs may ignore their saved rules until the controller restarts. Blinking modes can flash rapidly.</Notice>
    <div className="settings-grid">
      <section className="panel">
        <h3>Temporary light test</h3>
        <Preview b={block} lamp={lamp}/>
        <NumberField label="First LED" min={0} max={127} value={lamp.led} set={led => { change({ led }); length(Math.min(count, 128 - led)); }}/>
        <NumberField label="LED count" min={1} max={Math.min(30, 128 - lamp.led)} value={count} set={length}/>
        <SelectField label="Light mode" value={lamp.mode} set={mode => change({ mode })} choices={LED_MODES.slice(0, 6)}/>
        <SelectField label="Color mode" value={lamp.colorMode} set={colorMode => change({ colorMode })} choices={LED_COLOR_MODES.slice(0, 7)}/>
        <div className="row">
          <button className="btn primary" disabled={!send || disabled || lamp.mode > 5 || lamp.colorMode > 6} onClick={() => preview()}><Lightbulb/>Send test</button>
          <button className="btn" disabled={!send || disabled || !sent.length} onClick={() => preview(true)}>Turn off last test</button>
        </div>
        {!send && <p className="dim">Open a controller to send test colors.</p>}
        {(lamp.mode > 5 || lamp.colorMode > 6) && <Notice kind="warn">Choose a supported light and color mode to test.</Notice>}
        {!!sent.length && <p className="dim">Last test · {sent.map(l => l.led).join(', ')}</p>}
      </section>
      <section className="panel">
        {(['c1', 'c2'] as const).map((key, n) => <Color key={key} name={'Color ' + (n + 1)} value={lamp[key]} set={v => change({ [key]: v })}/>)}
      </section>
    </div>
  </>;
}
