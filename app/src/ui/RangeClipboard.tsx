import { useMemo, useState, type ReactNode } from 'react';
import { Clipboard, ClipboardPaste, Copy } from 'lucide-react';
import { Sections } from './Settings';
import { messageOf, Modal, Notice, NumberField } from './shared';

export type ClipboardSlot<T> = { current?: { data: T; source: string; first: number; last: number; detail: string } };
type Preview = { details: ReactNode; next: Uint8Array };

/** Shared between the open workspaces in this window. The OS clipboard never changes. */
export function RangeClipboard<T>({ slot, label, entry, current, total, source, capture, preview, apply, options, pasteOptions, initial, onOpen, scopeNote }: {
  slot: ClipboardSlot<T>; label: string; entry: string; current: number; total: number; source: string;
  capture: (first: number, last: number) => { data: T; detail: string };
  preview: (data: T, destination: number) => Preview;
  apply: (next: Uint8Array, dest: number) => void;
  options?: ReactNode;
  pasteOptions?: ReactNode;
  initial?: [number, number];
  onOpen?: () => void;
  scopeNote?: string;
}) {
  const [open, show] = useState(false);
  const [paste, mode] = useState(false);
  const [first, start] = useState(current), [last, end] = useState(current);
  const [dest, target] = useState(current);
  const [, redraw] = useState(0);
  const copied = slot.current;
  const range = (a: number, b: number) => entry + (a === b ? ' ' : 's ') + (a + 1) + (a === b ? '' : '–' + (b + 1));
  const clear = () => { delete slot.current; mode(false); redraw(n => n + 1); };

  const { error, candidate, captureResult } = useMemo(() => {
    if (!open) return {};
    try {
      return paste && copied ? { candidate: preview(copied.data, dest) } : { captureResult: capture(first, last) };
    } catch (e) { return { error: messageOf(e) }; }
  }, [open, paste, copied, dest, first, last, capture, preview]);

  function body() {
    return <Modal title={label + ' clipboard'} wide onClose={() => show(false)}>
      {copied ? <div className="spread">
        <div><b>{copied.source} · {range(copied.first, copied.last)}</b><p>{copied.detail}</p></div>
        <button className="link" onClick={clear}>Clear clipboard</button>
      </div> : !scopeNote && <p>Copy a range, then open this clipboard here or in another workspace. Closing or reloading this window clears the copy.</p>}
      {scopeNote && <p className="dim">{scopeNote}</p>}
      {copied && <Sections names={['Copy', 'Paste']} selected={+paste} select={n => mode(n === 1)} label="Clipboard action"/>}
      {paste && copied ? <>
        <NumberField label={'Destination ' + entry.toLowerCase()} value={dest + 1} min={1} max={total} set={v => target(v - 1)}/>
        {pasteOptions}
        {!error && <p>Replace {range(dest, dest + copied.last - copied.first).toLowerCase()} in <b>{source}</b>. Undo restores this whole edit.</p>}
        {candidate?.details}
      </> : <>
        {options}
        <div className="settings-grid">
          <NumberField label={'First ' + entry.toLowerCase()} value={first + 1} min={1} max={total} set={v => { start(v - 1); end(n => Math.max(n, v - 1)); }}/>
          <NumberField label={'Last ' + entry.toLowerCase()} value={last + 1} min={1} max={total} set={v => end(v - 1)}/>
        </div>
        {captureResult && <p>{source} · {range(first, last)} · {captureResult.detail}</p>}
      </>}
      {error && <Notice kind="warn">{error}</Notice>}
      <div className="actions">
        <button className="btn" onClick={() => show(false)}>Cancel</button>
        {paste && copied ? <button className="btn primary" disabled={!candidate} onClick={() => {
          if (!candidate) return;
          show(false); apply(candidate.next, dest);
        }}><ClipboardPaste/>Paste into draft</button> :
          <button className="btn primary" disabled={!captureResult} onClick={() => {
            if (!captureResult) return;
            slot.current = { ...captureResult, source, first, last }; show(false);
          }}><Copy/>{copied ? 'Replace copy' : 'Copy selection'}</button>}
      </div>
    </Modal>;
  }

  return <>
    <button className="btn" aria-label={label + ' clipboard'} onClick={() => {
      onOpen?.();
      start(initial?.[0] ?? current); end(initial?.[1] ?? current); target(current);
      mode(!!slot.current); show(true);
    }}><Clipboard/>{copied ? 'Paste or copy' : 'Clipboard'}</button>
    {open && body()}
  </>;
}
