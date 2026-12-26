import { useState } from 'react';
import { Keyboard, MousePointer2, Usb } from 'lucide-react';
import type { Editor } from '../App';
import type { Session } from '../session';
import {
  fixedAxes, idSettings, keyboardMode, keySettings, mouseSettings, pointFields, pulseSettings,
  SCREEN_POINTS, screenSettings, trimFields, usbSettings,
} from '../core/device';
import { CLASSIC_SIZE } from '../core/block';
import { outputOf } from '../core/outputs';
import { flag } from '../core/settings';
import { EncoderTable } from './EncoderTable';
import { ProfileLabel } from './ProfileNames';
import { Hats } from './Hats';
import { Sections, SettingGroup, SettingRow, Settings } from './Settings';
import { Modules, Ports } from './Modules';
import { Overview } from './Overview';
import { Notice, range } from './shared';

export const DEVICE_SECTIONS = ['USB & keys', 'Timing & trim', 'POV hats', 'Mouse', 'Modules', 'Ports', 'Summary'];

export function Device({ ed, session }: { ed: Editor; session: Session }) {
  const [tab, setTab] = useState(ed.index ?? 0);
  const select = (n: number) => { setTab(n); window.scrollTo({ top: 0 }); };
  return <>
    <div className="spread">
      <Sections names={DEVICE_SECTIONS} selected={tab} select={select} label="Device settings"/>
    </div>
    {tab === 0 && <USB ed={ed}/>}
    {tab === 1 && <div className="settings-grid">
      <section className="panel">
        <h3>Buttons & encoders</h3>
        <Settings ed={ed} fields={pulseSettings}/>
        <EncoderTable ed={ed}/>
      </section>
      <SettingGroup title="Trimming & limits" ed={ed} fields={trimFields(ed.block)}/>
      <SettingGroup title="Fixed axes" ed={ed} fields={fixedAxes(ed.block)}/>
    </div>}
    {tab === 2 && <Hats ed={ed} initial={ed.index === 2 ? ed.selection?.record : undefined} select={select} buttons={line => ed.go('buttons', line)}/>}
    {tab === 3 && <Mouse ed={ed} select={select}/>}
    {tab === 4 && <Modules ed={ed} initial={ed.index === 4 ? ed.selection?.record : undefined}/>}
    {tab === 5 && <Ports ed={ed}/>}
    {tab === 6 && <Overview ed={ed} session={session}/>}
  </>;
}

function USB({ ed }: { ed: Editor }) {
  const b = ed.block;
  const keys = range(128).filter(i => outputOf(b, i) === 'key');
  return <div className="settings-grid">
    <section className="panel">
      <h3><Usb size={18}/> Controller interface</h3>
      <p className="dim">These settings affect what your operating system and games see after restart.</p>
      <ProfileLabel ed={ed}/>
      <Settings ed={ed} fields={usbSettings(b)}/>
      <details>
        <summary>USB identity</summary>
        <Notice kind="warn">Changing a product ID can reset game bindings and require granting access to the controller again. Support varies by firmware.</Notice>
        <Settings ed={ed} fields={idSettings}/>
        {!!(ed.original[0xb] & 2) && <SettingRow ed={ed} def={flag('Hide vendor interface', 0xb, 1)}/>}
      </details>
    </section>
    <section className="panel">
      <h3><Keyboard size={18}/> Keyboard & media</h3>
      <p className="dim">Set up key combinations and media actions on each logical output in <button className="link" onClick={() => ed.go('buttons')}>Buttons</button>.</p>
      <Settings ed={ed} fields={keySettings}/>
      {!!keys.length && (!keyboardMode.read(b) || !(b[0xb] & 8)) && <Notice kind="warn">
        {keys.length} {keys.length === 1 ? 'keyboard shortcut needs' : 'keyboard shortcuts need'} both logical mapping and the virtual keyboard.
      </Notice>}
      {!!keys.length && keyboardMode.read(b) === 2 && <Notice>Modified mode may ignore held modifiers. Use Classic for key combinations.</Notice>}
      {!!(b[0x17] & 1) && <Notice kind="warn">Review system commands before writing. Connected devices may issue power commands immediately.</Notice>}
    </section>
  </div>;
}

function Mouse({ ed, select }: { ed: Editor; select: (n: number) => void }) {
  const b = ed.block, mode = b[0x2a] & 3;
  const [point, pick] = useState(0);
  const positions = range(b.length === CLASSIC_SIZE ? 1 : SCREEN_POINTS).map(i => pointFields(i).map(f => f.read(b)));
  const [width, height] = screenSettings.slice(0, 2).map(f => f.read(b));
  const dimensions = width > 0 && height > 0;
  const pointAt = (x: number, y: number) => ed.edit(d => {
    const [fx, fy] = pointFields(point);
    fx.write(d, Math.round(Math.min(1, Math.max(0, x)) * (width - 1)));
    fy.write(d, Math.round(Math.min(1, Math.max(0, y)) * (height - 1)));
  }, 'static');
  return <div className="settings-grid">
    <section className="panel">
      <h3><MousePointer2 size={18}/> Virtual mouse</h3>
      <p className="dim">Bind a mini-stick through <button className="link" onClick={() => select(2)}>POV hats</button>. Set clicks, the wheel and point jumps in <button className="link" onClick={() => ed.go('buttons')}>Buttons</button>.</p>
      <Settings ed={ed} fields={mouseSettings}/>
      {!!mode && !!(b[0x2a] & 4) && <Notice kind="warn">Always on can move your pointer even at rest. Check the axis center and dead zone first.</Notice>}
      <h3>Screen</h3>
      <Settings ed={ed} fields={screenSettings}/>
      {mode >= 2 && !dimensions && <Notice kind="warn">Set both dimensions for absolute positioning.</Notice>}
      <p className="dim">Each coordinate stores 0–4095. Use the dimensions expected by the controller.</p>
    </section>
    <section className="panel">
      <h3>Screen points</h3>
      <p className="dim">Select a point, then enter coordinates or click on the screen preview.</p>
      <div className="row">
        <Sections label="Screen point" names={range(positions.length).map(i => 'P' + (i + 1))} selected={point} select={pick}/>
      </div>
      <svg className={'screen-map' + (dimensions ? ' active' : '')} viewBox="0 0 360 210" aria-label="Screen point preview" role="img"
        onClick={e => {
          if (!dimensions) return;
          const rect = e.currentTarget.getBoundingClientRect();
          pointAt((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
        }}>
        <path d="M0 105H360M180 0V210" stroke="currentColor" strokeDasharray="4 4"/>
        {dimensions ? [...range(positions.length).filter(i => i !== point), point].map(i => {
          const [x, y] = positions[i];
          if (x >= width || y >= height) return null;
          return <circle key={i} cx={x * 360 / (width - 1 || 1)} cy={y * 210 / (height - 1 || 1)} r={i === point ? 7 : 4}
            fill={i === point ? 'var(--accent)' : 'var(--fg-faint)'}/>;
        }) : <text x={180} y={108} textAnchor="middle">Enter screen dimensions to preview</text>}
      </svg>
      <Settings ed={ed} fields={pointFields(point)} key={point}/>
      {dimensions && (positions[point][0] >= width || positions[point][1] >= height) &&
        <Notice kind="warn">Point {point + 1} lies outside the configured screen.</Notice>}
      {dimensions && <button className="btn" onClick={() => pointAt(0.5, 0.5)}>Set to center</button>}
    </section>
  </div>;
}
