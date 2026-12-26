import { useSyncExternalStore } from 'react';
import { nameIni, parseProfileNames, slotLabel, type ProfileNames } from '../core/profileNames';
import type { Capability } from '../core/metadata';

const key = 'vkb-unleashed:profile-names';
const empty: ProfileNames = new Map();
type Snapshot = { text: string | null; names: ProfileNames; error: string };
let current: Snapshot | undefined;
const subscribers = new Set<() => void>();

function read(): Snapshot {
  try {
    const text = localStorage.getItem(key);
    if (current && !current.error && current.text === text) return current;
    return { text, names: text ? parseProfileNames(text) : empty, error: '' };
  } catch {
    return { text: null, names: empty, error: 'Could not read local profile names. Check storage access before saving.' };
  }
}

function refresh() {
  const next = read();
  if (next === current || (next.error && next.error === current?.error)) return;
  current = next;
  for (const fn of subscribers) fn();
}

function storage(e: StorageEvent) {
  if (e.key === null || e.key === key) refresh();
}

function subscribe(fn: () => void) {
  if (!subscribers.size) {
    window.addEventListener('storage', storage);
    refresh();
  }
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
    if (!subscribers.size) window.removeEventListener('storage', storage);
  };
}

// Slot buttons receive live input updates. Never read or parse storage in that loop.
const snapshot = () => current ??= read();
export const useProfileNames = () => useSyncExternalStore(subscribe, snapshot);

export function useSlotLabel(info?: Capability) {
  const { names } = useProfileNames();
  return (n: number) => slotLabel(info, n, names);
}

export async function saveProfileNames(before: ProfileNames, after: ProfileNames) {
  const save = () => {
    refresh();
    const state = snapshot();
    if (state.error) throw new Error(state.error);
    if (state.names !== before) throw new Error('Saved names changed in another window. Review the latest entries and try again.');
    if (after.size) localStorage.setItem(key, nameIni(after));
    else localStorage.removeItem(key);
    refresh();
  };
  if (navigator.locks) await navigator.locks.request(key, save);
  else save();
}
