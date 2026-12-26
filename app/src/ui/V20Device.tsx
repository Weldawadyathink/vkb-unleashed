import { useState } from 'react';
import type { Editor } from '../App';
import { keyboardMode, ngFixSettings, ngKeySettings, ngMouseSettings, ngPulseSettings, ngTrimSettings, usbSettings } from '../core/device';
import { outputAt } from '../core/outputs';
import { chainSettings, matrixSettings, ngSystemAddress, spiSettings } from '../core/ports';
import { ngOutput } from '../core/v20';
import { Hats } from './Hats';
import { Sections, SettingGroup, Settings } from './Settings';
import { Notice, range } from './shared';

type Editable = Pick<Editor, 'block' | 'original' | 'edit'>;

export function V20Device({ ed, buttons }: { ed: Editable; buttons: () => void }) {
  const [section, select] = useState(0);
  const b = ed.block;
  const keys = range(128).filter(i => outputAt(b, ngOutput(i)) === 'key');
  const [width, height, x, y] = ngMouseSettings.slice(2).map(f => f.read(b));
  return <>
    <div className="ng-mode">
      <Sections names={['USB & keys', 'Timing & trim', 'POV hats', 'Mouse', 'Ports']} selected={section} select={select} label="Device settings"/>
    </div>
    {section === 0 && <div className="settings-grid">
      <SettingGroup title="Controller interface" ed={ed} fields={usbSettings(b)}
        caption="These fields are in the controller record. Changing the reported controls can affect game bindings."/>
      <section className="panel">
        <h3>Keyboard & media</h3>
        <p className="dim">Set up shortcuts on the logical layer in <button className="link" onClick={buttons}>Buttons</button>.</p>
        <Settings ed={ed} fields={ngKeySettings}/>
        {keys.length > 0 && (!keyboardMode.read(b) || !(b[0xb] & 8)) && <Notice kind="warn">
          Keyboard assignments require both logical mapping and the virtual keyboard.
        </Notice>}
        {!!(b[0x17] & 1) && <Notice kind="warn">System commands can sleep or power off your computer. Check mapped outputs.</Notice>}
      </section>
    </div>}
    {section === 1 && <div className="settings-grid">
      <SettingGroup title="Buttons & encoders" ed={ed} fields={ngPulseSettings}/>
      <SettingGroup title="Trimming & limits" ed={ed} fields={ngTrimSettings}/>
      <SettingGroup title="Fixed axes" ed={ed} fields={ngFixSettings}/>
    </div>}
    {section === 2 && <Hats ed={ed} select={select} buttons={buttons}/>}
    {section === 3 && <div className="settings-grid">
      <SettingGroup title="Mouse" ed={ed} fields={ngMouseSettings.slice(0, 2)}
        caption="Configure a hat to control the pointer or assign a mouse action to a logical output."/>
      <section className="panel">
        <h3>Screen coordinates</h3>
        <p className="dim">These values apply to absolute movement. Only the first screen point has a confirmed location in V20.</p>
        <Settings ed={ed} fields={ngMouseSettings.slice(2)}/>
        {width > 0 && height > 0 && (x >= width || y >= height) && <Notice kind="warn">The point is outside the screen.</Notice>}
      </section>
    </div>}
    {section === 4 && <>
      <p className="intro">These shared settings affect every profile on the controller. Check the port wiring and save a copy before editing.</p>
      <div className="settings-grid">
        <SettingGroup ed={ed} title="Serial peripherals" fields={spiSettings(b)}/>
        <SettingGroup ed={ed} title="LED chain" fields={chainSettings(true)}/>
        <section className="panel">
          <h3>Button matrix</h3>
          <Settings ed={ed} fields={matrixSettings}/>
          <h3>Controller address</h3>
          <Settings ed={ed} fields={ngSystemAddress}/>
        </section>
      </div>
    </>}
  </>;
}
