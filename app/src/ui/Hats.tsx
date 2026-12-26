import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Editor } from '../App';
import { hatCount } from '../core/block';
import { hex } from '../core/bytes';
import { hatRecord, POV_OUTPUTS, povOutput, povSettings, POV_TYPES, povWarnings, restoreRange } from '../core/device';
import { Sections, Settings } from './Settings';
import { Notice, range } from './shared';

export function Hats({ ed, select, buttons }: {
  ed: Pick<Editor, 'block' | 'original' | 'edit'>; select: (n: number) => void; buttons: () => void;
}) {
  const [index, pick] = useState(0);
  const b = ed.block, { at, size, flags, ng } = hatRecord(b, index), type = b[at] & 7, mode = povOutput(b, index);
  const { main, axes } = povSettings(b, index);
  const count = b[0x1e] & 7;
  const changed = b.subarray(at, at + size).some((v, n) => ed.original[at + n] !== v);
  return <>
    <div className="spread">
      <Sections names={range(hatCount(b)).map(i => 'Hat ' + (i + 1))} label="Hat record" selected={index} select={pick}/>
      <small>{POV_TYPES[type] ?? 'Stored type ' + type} → {POV_OUTPUTS[mode] ?? 'Stored mode ' + mode}</small>
    </div>
    {index >= count && mode === 0 && <Notice>This hat is beyond the {count} reported over USB. Adjust <button className="link" onClick={() => select(0)}>POV hats</button> to expose it.</Notice>}
    {povWarnings(b, index).map(m => <Notice key={m} kind="warn">{m} <button className="link" onClick={() => select(mode === 4 || mode === 5 ? 3 : 0)}>Open settings</button></Notice>)}
    <div className="settings-grid" key={index}>
      <section className="panel">
        <h3>Hat {index + 1} output</h3>
        <Settings ed={ed} fields={main}/>
        {type === 0 && <p className="dim">Route four directional contacts to this hat by selecting POV switch in <button className="link" onClick={buttons}>Buttons</button>.</p>}
        {!!(b[flags] & (ng ? 8 : 128)) && <p className="dim">Assign a mini-stick switch to activate this hat from a button.</p>}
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
