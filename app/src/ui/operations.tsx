import { useCallback, useRef, useState, type ReactNode } from 'react';
import { LoaderCircle, Usb } from 'lucide-react';
import { pickAgain, type Session, type Repick, type Progress } from '../session';
import type { Transport } from '../core/protocol';
import { Modal, Notice, messageOf } from './shared';

export type Interact = <T>(title: string, render: (answer: (value: T) => void) => ReactNode) => Promise<T>;
export type Run = <T>(task: (progress: Progress, repick: Repick, interact: Interact) => Promise<T>, done: (result: T) => void, failed?: (reason: string) => void) => Promise<void>;

export interface DeviceActions {
  run: Run;
  importProfile: (name: string, block: Uint8Array) => void;
  clearMacroBaseline: () => void;
  replace: (block: Uint8Array, message: string, retainDraft?: boolean) => void;
  notify: (message: string) => void;
}

export function useOperation(session: Session | undefined, refresh: () => void, background?: string) {
  const [status, progress] = useState('');
  const [error, setError] = useState('');
  const [pick, setPick] = useState<{ resolve: (t: Transport) => void; reject: (e: Error) => void } | null>(null);
  const [choosing, choose] = useState(false);
  const [step, setStep] = useState<{ title: string; content: ReactNode }>();
  const active = useRef(false);
  const run = useCallback<Run>(async (task, done, failed) => {
    if (active.current) return;
    active.current = true;
    setError(''); progress('Checking connection…');
    try {
      const interact: Interact = (title, render) => new Promise(resolve => {
        setStep({ title, content: render(value => { setStep(undefined); resolve(value); }) });
      });
      const value = await task(progress, () => new Promise<Transport>((resolve, reject) => setPick({ resolve, reject })), interact);
      done(value);
    } catch (err) {
      setError(messageOf(err));
      failed?.(messageOf(err));
    } finally {
      active.current = false;
      setStep(undefined); setPick(null); progress(''); refresh();
    }
  }, [refresh]);

  async function request() {
    if (!session) return;
    choose(true); setError('');
    try {
      const candidate = await pickAgain(session);
      if (candidate && pick) { pick.resolve(candidate); setPick(null); setError(''); }
    } catch (e) { setError(messageOf(e)); }
    finally { choose(false); }
  }

  const dialog = step ? <Modal title={step.title} locked wide onClose={() => {}}>{step.content}</Modal> :
    status || error ? <Modal title={status ? 'Controller operation' : 'Couldn’t complete operation'}
    locked={!!status} onClose={() => setError('')}>
    {background && <p><b>{background}</b> · Game profiles</p>}
    {status && <p className="row" role="status"><LoaderCircle className="spin"/>{status}</p>}
    {error && <Notice kind="warn">{error}</Notice>}
    {pick && <>
      <p>Some browsers drop USB access when a controller restarts. Choose the same unit to finish verification.</p>
      <div className="actions">
        <button className="btn" disabled={choosing} onClick={() => pick.reject(new Error('Verification cancelled. Reconnect and check the settings before making further changes.'))}>Check later</button>
        <button className="btn primary" disabled={choosing} onClick={request}><Usb/>Pick controller again</button>
      </div>
    </>}
    {!status && <div className="actions"><button className="btn" onClick={() => setError('')}>Close</button></div>}
  </Modal> : null;
  return { run, dialog, busy: !!status, active, attention: !!pick || !!error };
}
