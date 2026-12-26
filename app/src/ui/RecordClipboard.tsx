import { useCallback, useState } from 'react';
import type { Editor } from '../App';
import { firmwareText, formatName } from '../core/block';
import { layerNames, type Layer } from '../core/buttonGroup';
import { physicalOwner } from '../core/physical';
import { copyRecords, multiplierDifferences, pasteRecords, recordCount, type RecordArea, type RecordCopy } from '../core/recordClipboard';
import { physicalFunction } from '../core/schema';
import { Diff } from './Diff';
import { RangeClipboard, type ClipboardSlot } from './RangeClipboard';
import { Notice } from './shared';

const slots: Record<RecordArea, ClipboardSlot<RecordCopy>> = { buttons: {}, logic: {}, leds: {} };
const titles = { buttons: 'Button', logic: 'Boolean', leds: 'Lighting' };
const entries = { buttons: 'Line', logic: 'Record', leds: 'Rule' };

export function RecordClipboard({ area, ed, index, select }: {
  area: RecordArea; ed: Editor; index: number; select: (n: number) => void;
}) {
  const b = ed.block;
  const [layer, choose] = useState<Layer>('both');
  const isButton = area === 'buttons';
  const first = isButton ? physicalOwner(b, index) : index;
  const last = isButton && physicalFunction(b, first).wide && first < 127 ? first + 1 : first;
  const capture = useCallback((from: number, to: number) => ({
    data: copyRecords(b, area, from, to, layer),
    detail: (isButton ? layerNames[layer] + ' · ' : '') + formatName(b.length) + ' · Firmware ' + firmwareText(b),
  }), [b, area, isButton, layer]);

  const preview = useCallback((copy: RecordCopy, target: number) => {
    const next = pasteRecords(b, copy, target);
    if (next.every((v, i) => v === b[i])) throw new Error('The destination already matches the copy.');
    return { next, details: <>
      <Notice>Explicit links keep their original numbers. Check the target wiring and any dependent functions.
        {copy.area === 'buttons' && copy.layer !== 'logical' && ' Ordinary buttons with no Shift override follow the new line.'}
        {copy.area === 'buttons' && copy.layer !== 'physical' && ' Auto follows the new line number.'}</Notice>
      {multiplierDifferences(b, copy).map(issue => <Notice kind="warn" key={issue}>{issue}</Notice>)}
      <Diff before={b} after={next}/>
    </> };
  }, [b]);

  return <RangeClipboard slot={slots[area]} label={titles[area]} entry={entries[area]}
    current={index} initial={[first, last]} total={recordCount(b, area)} source={ed.workspace}
    capture={capture} preview={preview} apply={(next, target) => ed.edit(d => d.set(next), 'static', undefined, () => select(target))}
    options={isButton && <label className="field">Copy layer<select value={layer} onChange={e => choose(e.target.value as Layer)}>
      {Object.entries(layerNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select></label>}/>;
}
