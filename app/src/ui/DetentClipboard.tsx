import { useCallback, useState } from 'react';
import type { Editor } from '../App';
import { firmwareText } from '../core/block';
import { copyDetents, pasteDetents, type DetentCopy } from '../core/detentClipboard';
import { detentWarnings, extended, type Throttle } from '../core/detents';
import { Diff } from './Diff';
import { RangeClipboard, type ClipboardSlot } from './RangeClipboard';
import { Issues, Notice, Toggle } from './shared';

const slot: ClipboardSlot<DetentCopy> = {};

export function DetentClipboard({ ed, family, current, total, select }: {
  ed: Editor; family: Throttle; current: number; total: number; select: (set: number) => void;
}) {
  const b = ed.block;
  const [travelOnly, travel] = useState(false);
  const capture = useCallback((first: number, last: number) => {
    const data = copyDetents(b, family, first, last);
    const layout = family === 'stecs' ? 'STECS' : family === 'tecsXT' ? 'TECS 0.94.52' :
      extended(b, family) ? 'TECS 0.93.89 extended' : 'TECS 0.93.89 fixed';
    const count = data.entries.reduce((n, entry) => n + entry.rows.filter(r => r.stop.type).length, 0);
    return { data, detail: layout + ' · Firmware ' + firmwareText(b) + ' · ' + count + ' active detents' };
  }, [b, family]);

  const preview = useCallback((data: DetentCopy, target: number) => {
    if (target + data.entries.length > total) throw new Error('The copied sets extend past the last visible set.');
    const next = pasteDetents(b, family, data, target, travelOnly);
    if (next.every((v, i) => v === b[i])) throw new Error('The destination already matches the copy.');
    const warnings = data.entries.flatMap((_, i) => detentWarnings(next, family, target + i)
      .map(warning => 'Set ' + (target + i + 1) + ' · ' + warning));
    return { next, details: <>
      <Notice>{travelOnly ? 'Only the position and width of each active stop change. Check that the same physical frame is installed.' :
        'This replaces all stops in each selected set, including hidden positions, event lines and any set names. Check the destination button assignments.'}
        {' '}The active set and controller calibration stay unchanged.</Notice>
      <Issues list={warnings}/>
      <Diff before={b} after={next} layout={family}/>
    </> };
  }, [b, family, total, travelOnly]);
  return <RangeClipboard slot={slot} label="Detent" entry="Set" current={current} total={total} source={ed.workspace}
    capture={capture} preview={preview} apply={(next, target) => ed.edit(d => d.set(next), 'static', undefined, () => select(target))}
    options={<p>Copy whole sets, including hidden stops. When pasting, choose whether to keep the destination event lines and settings.</p>}
    pasteOptions={<Toggle label="Positions and widths only" checked={travelOnly} set={travel}/>}/>;
}
