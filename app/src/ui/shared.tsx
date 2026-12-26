import { useEffect, useLayoutEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, Info, X } from 'lucide-react';
import { isPairFile, PROFILE_ACCEPT, readProfile } from '../core/block';

export const REPO = 'https://github.com/Weldawadyathink/vkb-unleashed';
export const DOWNLOADS = 'https://vkbsimcontrollers.com/pages/downloads';
export const messageOf = (err: unknown) => err instanceof Error ? err.message : String(err);
export const hexId = (n: number, width = 4) => n.toString(16).toUpperCase().padStart(width, '0');
export const range = (count: number) => Array.from({ length: count }, (_, i) => i);

export function Modal({ title, children, onClose, locked = false, wide = false }: {
  title: string; children: ReactNode; onClose: () => void; locked?: boolean; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Close while the dialog is still mounted so the browser restores focus to the opener.
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog className={wide ? 'wide' : ''} ref={ref} aria-labelledby={id}
    onCancel={e => { e.preventDefault(); if (!locked) onClose(); }}
    onClick={e => { if (e.target === ref.current && !locked) onClose(); }}>
    <div className="modal-content">
      <header><h2 id={id}>{title}</h2><button className="icon-btn" type="button" onClick={onClose} aria-label="Close dialog" disabled={locked}><X /></button></header>
      <div className="modal-body">{children}</div>
    </div>
  </dialog>;
}

export function Notice({ children, kind = 'info' }: { children: ReactNode; kind?: 'warn' | 'ok' | 'info' }) {
  const Icon = kind === 'warn' ? AlertTriangle : kind === 'ok' ? CheckCircle2 : Info;
  return <div className={'notice ' + kind} role={kind === 'warn' ? 'alert' : 'status'}><Icon size={18}/><div>{children}</div></div>;
}

export function ProfileFile({ label, load, macro, detents, v20, batch, disabled, onError, className = 'btn' }: {
  label: ReactNode; load: (name: string, block: Uint8Array) => void;
  batch?: (files: File[]) => void;
  macro?: (file: File) => void; detents?: (file: File) => void; v20?: (file: File) => void; disabled?: boolean; onError: (message: string) => void; className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  return <>
    <button className={className} onClick={() => ref.current?.click()} disabled={disabled || reading}>
      <FileUp size={17} />{reading ? 'Opening…' : label}
    </button>
    <input type="file" hidden ref={ref} multiple={!!batch}
      accept={PROFILE_ACCEPT + (macro ? ',.mcr' : '') + (detents ? ',.dtb' : '') + (batch ? ',.zip,.rar,.vkb' : '')}
      aria-label="Choose profile file" onChange={async e => {
      const files = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = '';
      const file = files[0];
      if (!file) return;
      if (batch && (files.length > 1 || /\.(zip|rar|vkb)$/i.test(file.name))) { batch(files); return; }
      if (detents && /\.dtb$/i.test(file.name)) { detents(file); return; }
      if (v20 && isPairFile(file)) { v20(file); return; }
      if (macro && /\.mcr(?:\.bak)?$/i.test(file.name)) { macro(file); return; }
      setReading(true);
      try { load(file.name, await readProfile(file)); }
      catch (err) { onError(messageOf(err)); }
      finally { setReading(false); }
    }}/>
  </>;
}

// Accept partially typed numbers, but never commit NaN, fractions out of step or wrapped bit fields.
export function Numeric({ value, min = 0, max = 255, step = 1, set, label, disabled, commitOnBlur }: {
  value: number; min?: number; max?: number; step?: number; set: (value: number) => void; label?: string; disabled?: boolean;
  commitOnBlur?: boolean;
}) {
  const [typing, type] = useState<string | null>(null);
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) type(null);
    last.current = value;
  }, [value]);
  const pending = commitOnBlur && typing !== null;
  return <input type="number" min={min} max={max} step={step} data-commit-on-blur={pending || undefined}
    value={typing ?? value} required={pending} aria-label={label} disabled={disabled}
    onKeyDown={e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!pending || e.currentTarget.reportValidity()) e.currentTarget.blur();
      }
      if (e.key === 'Escape' && commitOnBlur) type(null);
    }}
    onChange={e => {
      const input = e.currentTarget;
      type(input.value);
      if (commitOnBlur || !Number.isFinite(input.valueAsNumber) || !input.validity.valid) return;
      last.current = input.valueAsNumber;
      set(input.valueAsNumber);
    }}
    onBlur={e => {
      const input = e.currentTarget;
      if (pending && Number.isFinite(input.valueAsNumber) && input.validity.valid) set(input.valueAsNumber);
      type(null);
    }} />;
}

export function NumberField({ label, ...props }: Omit<Parameters<typeof Numeric>[0], 'label'> & { label: string }) {
  return <label className="field"><span>{label}</span><Numeric {...props} /></label>;
}

export function Toggle({ label, checked, set, disabled }: { label: ReactNode; checked: boolean; set: (v: boolean) => void; disabled?: boolean }) {
  return <label className="toggle"><input type="checkbox" checked={checked} onChange={e => set(e.target.checked)} disabled={disabled}/>{label}</label>;
}

export function SelectField({ label, value, set, choices, disabled, start = 0 }: {
  label: string; value: number; set: (v: number) => void; choices: readonly string[]; disabled?: boolean; start?: number;
}) {
  return <label className="field"><span>{label}</span><select value={value} onChange={e => set(+e.target.value)} disabled={disabled}>
    {(value < start || value >= start + choices.length) && <option value={value}>Stored value {value}</option>}
    {choices.map((name, i) => <option key={i} value={i + start}>{name}</option>)}
  </select></label>;
}

export function Issues({ list }: { list: string[] }) {
  return list.length ? <Notice kind="warn">{list.slice(0, 5).map(issue => <p key={issue}>{issue}</p>)}
    {list.length > 5 && <details><summary>{list.length - 5} more warnings</summary>
      {list.slice(5).map(issue => <p key={issue}>{issue}</p>)}</details>}</Notice> : null;
}
