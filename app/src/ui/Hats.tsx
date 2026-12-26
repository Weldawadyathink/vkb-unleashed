import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Editor } from '../App';
import { hatCount } from '../core/block';
import { hex } from '../core/bytes';
import { hasHatMouseSource, hatLayer, hatOverlaps, hatRecord, povButtonRange, povFormat, povOutput, povSettings, povType, povWarnings, restoreRange } from '../core/device';
import { Sections, Settings } from './Settings';
import { Notice, range } from './shared';

export function Hats({ ed, select, buttons, initial = 0 }: {
  initial?: number;
  ed: Pick<Editor, 'block' | 'original' | 'edit'>; select: (n: number) => void; buttons: (index?: number, mode?: number) => void;
}) {
  const [index, pick] = useState(initial);
  const b = ed.block, { at, size, flags, ng } = hatRecord(b, index), type = povType(b, index), mode = povOutput(b, index);
  const { main, axes } = povSettings(b, index);
  const { layout, types, outputs, split } = povFormat(b), lines = povButtonRange(b, index);
  if (layout === 'buttons') return <Notice>
    These earlier profiles predate the separate hat editor. Set directional assignments in{' '}
    <button className="link" onClick={() => buttons()}>Buttons</button> and the reported hat count in{' '}
    <button className="link" onClick={() => select(0)}>USB &amp; keys</button>. The later record area is preserved.
  </Notice>;
  const count = b[0x1e] & 7;
  const changed = b.subarray(at, at + size).some((v, n) => ed.original[at + n] !== v);
  return <>
    <div className="spread">
      <Sections names={range(hatCount(b)).map(i => 'Hat ' + (i + 1))} label="Hat record" selected={index} select={pick}/>
      <small>{types[type] ?? 'Stored type ' + type} → {outputs[mode] ?? 'Stored mode ' + mode}</small>
    </div>
    {!split && <p className="dim small">Hat format · VKBDevCfg {layout}. Check the original configurator version before editing.</p>}
    {index >= count && mode === 0 && <Notice>This hat is beyond the {count} reported over USB. Adjust <button className="link" onClick={() => select(0)}>POV hats</button> to expose it.</Notice>}
    {hatOverlaps(b, index).map(message => <Notice key={message} kind="warn">{message}</Notice>)}
    {povWarnings(b, index).map(m => <Notice key={m} kind="warn">{m} <button className="link" onClick={() => select(mode === 4 || mode === 5 ? 3 : 0)}>Open settings</button></Notice>)}
    <div className="settings-grid" key={index}>
      <section className="panel">
        <h3>Hat {index + 1} output</h3>
        <Settings ed={ed} fields={main}/>
        {lines && lines.first > 0 && !lines.ambiguous && <p className="dim">
          {hatLayer(mode)} lines {lines.first}–{lines.first + lines.count - 1} are reserved for this hat.{' '}
          <button className="link" onClick={() => buttons(lines.first - 1, mode)}>Inspect line {lines.first}</button>
        </p>}
        {mode === 7 && lines && <p className="dim small">Experimental physical output. Check the full range in Buttons before writing.</p>}
        {(mode === 4 || mode === 5) && type > 0 && type < 4 && hasHatMouseSource(b) &&
          <p className="dim small">Mouse source shares a setting with Numpad center position. Recheck it when switching modes.</p>}
        {!split && mode === 3 && <p className="dim">The earlier Numpad key setting is preserved.</p>}
        {type === 0 && <p className="dim">Route four directional contacts to this hat by selecting POV switch in <button className="link" onClick={() => buttons()}>Buttons</button>.</p>}
        {layout !== '0.79.99' && !!(b[flags] & (ng ? 8 : 128)) && <p className="dim">Assign a mini-stick switch to activate this hat from a button.</p>}
        <div className="binary-summary"><code>{hex(b.subarray(at, at + size))}</code>
          <button className="btn ghost" disabled={!changed} onClick={() => ed.edit(d => restoreRange(d, ed.original, at, size))}><RotateCcw/>Reset hat</button></div>
      </section>
      <section className="panel">
        <h3>Axis binding</h3>
        {type === 0 && <p className="dim">A discrete hat uses physical buttons. Stored mini-stick settings remain available.</p>}
        {index > 1 && <p className="dim">Some controllers support analog mini-sticks only on hats 1 and 2.</p>}
        <Settings ed={ed} fields={axes}/>
      </section>
    </div>
  </>;
}
