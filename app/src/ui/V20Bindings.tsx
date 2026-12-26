import { useEffect, useMemo, useRef } from 'react';
import { bindingRows } from '../core/bindings';
import { ngDeviceReport } from '../core/v20Report';
import { BindingPage } from './BindingSheets';
import type { BindingDraft } from './useBindingDraft';
import { useWatchedLines, type V20Watch } from './V20Watch';

function FollowContact({ watch, slot, press }: V20Watch & { press: (n: number) => void }) {
  const live = useWatchedLines(watch);
  const event = live?.monitor.lastPress;
  const last = useRef<typeof event>();
  const matches = slot !== undefined && live?.activeSlot === slot;
  useEffect(() => {
    if (!event || event === last.current) return;
    last.current = event;
    if (matches) press(event.control);
  }, [event, matches, press]);
  if (!live) return <small>Waiting for a marked joystick report.</small>;
  if (!matches) return <small role="status">Selection paused. The running profile must match slot {slot}.</small>;
  return <span className="pill ok">Live slot {slot}</span>;
}

export function V20Bindings({ draft, name, block, original, editAxis, editButton, watch, slot }: V20Watch & {
  draft: BindingDraft; name: string; block: Uint8Array; original: Uint8Array;
  editAxis: (index: number) => void; editButton: (index: number, tab: number) => void;
}) {
  const rows = useMemo(() => bindingRows(ngDeviceReport(name, block, original)), [name, block, original]);
  return <BindingPage block={block} draft={draft} name={name} dirty={block.some((v, i) => v !== original[i])} rows={rows}
    watch={watch ? press => <FollowContact watch={watch} slot={slot} press={press}/> : undefined}
    jump={row => row.kind === 'Axis' ? editAxis(row.number - 1) : editButton(row.number - 1, 1)}/>;
}
