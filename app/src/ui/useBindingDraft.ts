import { useRef, useState } from 'react';
import type { Sheet } from '../core/bindings';
import type { SavedSheet } from '../core/sheetLibrary';
import { appendEdit, type Timeline } from '../core/draft';
import type { Step } from './EditorTools';

const blank: Sheet = { title: '', notes: '', actions: {} };
const start = (sheet: Sheet): Timeline<Sheet> => ({ past: [], present: sheet, future: [] });

/** Keep the active sheet across tool, profile and controller switches. */
export function useBindingDraft() {
  const [saved, setSaved] = useState<SavedSheet>();
  const [history, update] = useState(() => start(blank));
  const [dialog, show] = useState<'save' | 'library' | 'dcs' | 'diagram'>();
  const group = useRef({ key: '', at: 0 });
  function edit(next: Sheet, key = '') {
    const at = performance.now();
    const together = !!key && group.current.key === key && at - group.current.at < 800;
    group.current = { key, at };
    update(h => appendEdit(h, next, together));
  }
  const step: Step = action => { group.current.key = ''; update(h => action(h)); };
  function load(sheet: Sheet = blank, ref?: SavedSheet) {
    group.current.key = '';
    update(start(sheet)); setSaved(ref); show(undefined);
  }
  function mark(ref: SavedSheet) {
    group.current.key = '';
    setSaved(ref);
    update(h => ({ ...h, present: ref.sheet }));
    show(undefined);
  }
  const dirty = history.present !== (saved?.sheet ?? blank);
  return { saved, history, sheet: history.present, dirty, edit, step, mark, load, dialog, show };
}

export type BindingDraft = ReturnType<typeof useBindingDraft>;
