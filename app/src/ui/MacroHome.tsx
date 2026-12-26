import { HelpButton } from './Help';
import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Save, X } from 'lucide-react';
import { HistoryButtons, useEditorKeys } from './EditorTools';
import { Macros } from './Macros';
import { useMacroDraft, type MacroSource } from './useMacroDraft';
import { Modal } from './shared';

/** Standalone banks have no controller, synthetic profile, or device transfer actions. */
export function MacroHome({ initial, close }: { initial?: MacroSource; close: () => void }) {
  const bank = useMacroDraft(initial);
  const [notice, notify] = useState('');
  const [leaving, ask] = useState(false);
  const save = () => { ask(false); bank.show('save'); };
  useEditorKeys({ guard: bank.dirty, save, step: bank.step, busy: !!bank.dialog || leaving });
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(''), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  return <>
    <header className="workspace-bar">
      <button className="icon-btn" aria-label="Back to home" onClick={() => bank.dirty ? ask(true) : close()}><ArrowLeft/></button>
      <h1>Macro editor</h1>
      <HelpButton start="MACROS#work-offline"/>
      <HistoryButtons history={bank.history} step={bank.step}/>
      <button className="btn primary" onClick={save}><Save/>Save bank</button>
    </header>
    <main className="work-page">
      <div className="spread"><h2>{bank.name || 'New macro bank'}</h2><span className="pill">Offline</span></div>
      <Macros bank={bank} session={{ name: 'Offline' }} actions={{ notify }}/>
    </main>
    {notice && <div className="toast" role="status"><Check/>{notice}
      <button className="icon-btn" aria-label="Dismiss notification" onClick={() => notify('')}><X/></button></div>}
    {leaving && <Modal title="Unsaved macros" onClose={() => ask(false)}>
      <p>Closing the editor will discard your changes. Save a copy in the local library or export the bank first.</p>
      <div className="actions">
        <button className="btn" onClick={() => ask(false)}>Keep editing</button>
        <button className="btn risky" onClick={close}>Discard and close</button>
        <button className="btn primary" onClick={save}>Save bank</button>
      </div>
    </Modal>}
  </>;
}
