import { useCallback, useRef, useState } from 'react';
import type { Editor } from '../App';
import { appendEdit, type Snapshot, type Timeline } from '../core/draft';
import { emptyBank, sameBank, validateBank, validMarker } from '../core/macros';
import { messageOf } from './shared';

type Window = 'save' | 'library' | 'read' | 'write' | 'group' | 'clear' | 'format';

/** The profile and the external macro EEPROM have independent baselines, histories and saves. */
export interface MacroSource { name: string; data: Uint8Array; legacy?: boolean }
type History = Timeline<Snapshot & { legacy?: boolean }>;
export function useMacroDraft(initial?: MacroSource, preferLegacy = false) {
  const [name, title] = useState(initial?.name);
  const [saved, markSaved] = useState<Uint8Array>(() => initial ? validateBank(initial.data, initial.legacy).slice() : emptyBank(preferLegacy));
  const [history, update] = useState<History>(() => ({
    past: [], present: { block: saved.slice(), legacy: initial?.legacy ?? (initial ? !validMarker(saved) : preferLegacy) }, future: [],
  }));
  const [deviceLegacy, setDeviceLegacy] = useState(false);
  const [device, setDevice] = useState<Uint8Array>();
  const [error, warn] = useState('');
  const [row, select] = useState(0);
  const [dialog, show] = useState<Window>();
  const last = useRef({ group: '', time: 0 });
  const { block, legacy = false } = history.present;
  const edit: Editor['edit'] = (change, _confidence, group, done) => {
    try {
      const next = block.slice();
      change(next);
      if (sameBank(next, block)) return;
      const time = performance.now();
      const merge = !!group && group === last.current.group && time - last.current.time < 600;
      last.current = { group: group || '', time };
      update(h => appendEdit(h, { block: next, legacy }, merge)); warn(''); done?.();
    } catch (err) { warn(messageOf(err)); }
  };
  const step = useCallback((fn: (h: History) => History) => {
    last.current.group = ''; update(fn); warn('');
  }, []);
  const replace = (file: Uint8Array, format: boolean) => {
    const data = validateBank(file, format).slice();
    if (legacy !== format || !sameBank(block, data)) step(h => appendEdit(h, { block: data, legacy: format }));
    show(undefined);
    return data;
  };
  // Even on a Classic controller, never treat an ambiguous current 370 ms
  // press as an enabled legacy bank just because of the connected target.
  const load = (file: Uint8Array, filename?: string, format = !validMarker(file)) => {
    markSaved(replace(file, format)); title(filename);
  };
  const read = (data: Uint8Array, keep = false, format = false) => {
    setDevice(validateBank(data, format)); setDeviceLegacy(format);
    if (!keep) load(data, undefined, format);
    else show(undefined);
  };
  const dirty = !sameBank(block, saved);
  const different = !device || deviceLegacy !== legacy || !sameBank(device, block);
  return { name, title, block, legacy, deviceLegacy, replace, original: device ?? saved, saved, device, dirty, different, history, step, edit, load, read, error, warn,
    dialog, show, markSaved, row, select, clearBaseline: () => setDevice(undefined) };
}

export type MacroDraft = ReturnType<typeof useMacroDraft>;
