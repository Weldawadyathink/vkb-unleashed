import { useCallback, useRef, useState } from 'react';
import type { Editor } from '../App';
import { draft, push, type History } from '../core/draft';
import { emptyBank, sameBank, validateBank } from '../core/macros';
import { messageOf } from './shared';

type Window = 'save' | 'library' | 'read' | 'write' | 'group' | 'clear';

/** The profile and the external macro EEPROM have independent baselines, histories and saves. */
export interface MacroSource { name: string; data: Uint8Array }
export function useMacroDraft(initial?: MacroSource) {
  const [name, title] = useState(initial?.name);
  const [saved, markSaved] = useState<Uint8Array>(() => initial ? validateBank(initial.data).slice() : emptyBank());
  const [history, update] = useState(() => draft(saved));
  const [device, setDevice] = useState<Uint8Array>();
  const [error, warn] = useState('');
  const [row, select] = useState(0);
  const [dialog, show] = useState<Window>();
  const last = useRef({ group: '', time: 0 });
  const block = history.present.block;
  const edit: Editor['edit'] = (change, _confidence, group, done) => {
    try {
      const next = block.slice();
      change(next);
      if (sameBank(next, block)) return;
      const time = performance.now();
      const merge = !!group && group === last.current.group && time - last.current.time < 600;
      last.current = { group: group || '', time };
      update(h => push(h, { block: next }, merge)); warn(''); done?.();
    } catch (err) { warn(messageOf(err)); }
  };
  const step = useCallback((fn: (h: History) => History) => {
    last.current.group = ''; update(fn); warn('');
  }, []);
  const load = (file: Uint8Array, filename?: string) => {
    const data = validateBank(file).slice();
    step(h => push(h, { block: data })); markSaved(data); title(filename); show(undefined);
  };
  const read = (data: Uint8Array, keep = false) => {
    setDevice(data);
    if (!keep) load(data);
    else show(undefined);
  };
  const dirty = !sameBank(block, saved);
  const different = !device || !sameBank(device, block);
  return { name, title, block, original: device ?? saved, saved, device, dirty, different, history, step, edit, load, read, error, warn,
    dialog, show, markSaved, row, select, clearBaseline: () => setDevice(undefined) };
}

export type MacroDraft = ReturnType<typeof useMacroDraft>;
