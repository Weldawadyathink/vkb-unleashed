import { useCallback, useState } from 'react';
import type { Editor } from '../App';
import { firmwareText } from '../core/block';
import { copyNgRecords, ngCopyCount, ngCopyLabels, ngCopyRange, pasteNgRecords, type NgCopyArea, type NgRecordCopy } from '../core/v20Clipboard';
import { RangeClipboard, type ClipboardSlot } from './RangeClipboard';
import { Differences } from './V20Compare';
import { Notice, Toggle } from './shared';

type Slots = Record<'Button' | 'Lighting' | 'Boolean', ClipboardSlot<NgRecordCopy>>;
const slots = (): Slots => ({ Button: {}, Lighting: {}, Boolean: {} });
const offline = slots();

// A device clipboard expires when the live draft closes, including on reread.
// It can never take its contents from an offline comparison or another slot.
export function ngClipboards(name: string, device: boolean) {
  return { name, device, slots: device ? slots() : offline };
}
export type NgClipboards = ReturnType<typeof ngClipboards>;

export function V20Clipboard({ area, scope, ed, index, select }: {
  area: Exclude<NgCopyArea, 'all'>; scope: NgClipboards; index: number; select: (n: number) => void;
  ed: Pick<Editor, 'block' | 'edit'>;
}) {
  const b = ed.block;
  const label = area === 'controller' || area === 'profile' ? 'Lighting' : area === 'logic' ? 'Boolean' : 'Button';
  const button = label === 'Button';
  const [all, choose] = useState(false);
  const from = button && all ? 'all' : area;
  const capture = useCallback((first: number, last: number) => ({
    data: copyNgRecords(b, from, first, last),
    detail: ngCopyLabels[from] + ' · V20 ' + firmwareText(b),
  }), [b, from]);

  const preview = useCallback((copy: NgRecordCopy, target: number) => {
    const to = copy.area === 'all' && button ? 'all' : area;
    const next = pasteNgRecords(b, copy, to, target);
    return { next, details: <>
      {area === 'controller' && <Notice kind="warn">Changing shared rules affects all slots. Check the triggers on every profile.</Notice>}
      <Notice>{ngCopyLabels[to]} · References keep their original numbers. Check the wiring, active layers and any dependent actions.
        {button && ' Check shortcuts before using them. Auto follows its new line.'}</Notice>
      <Differences baseline={b} data={next}/>
    </> };
  }, [b, area, button]);

  return <RangeClipboard slot={scope.slots[label]} label={label} entry={button ? 'Line' : area === 'logic' ? 'Record' : 'Rule'}
    current={index} initial={ngCopyRange(b, from, index)} total={ngCopyCount(area)}
    source={scope.name + ' · ' + ngCopyLabels[area]} capture={capture} preview={preview}
    apply={(next, target) => ed.edit(d => d.set(next), 'static', undefined, () => select(target))}
    scopeNote={scope.device ? 'This clipboard is private to the current device draft. Closing it or reading again clears the copy.' :
      'Copy here or to another offline V20 file with the same controller type and firmware. Closing this window clears the copy.'}
    options={button && <Toggle label="Copy all three layers" checked={all} set={choose}/>}/>;
}
