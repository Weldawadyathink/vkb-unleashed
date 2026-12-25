import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { readProfile } from './core/block';
import { pickController } from './core/webhid';
import { demoKey, type DemoKey } from './core/demoCatalog';
import type { MacroSource } from './ui/useMacroDraft';
import type { Session } from './session';
import { Help } from './ui/Help';
import { Home } from './ui/Home';
import { messageOf } from './ui/shared';
import { ToolBoundary } from './ui/ToolBoundary';

export type { Editor, Page } from './Workspace';

const Library = lazy(() => import('./ui/Profiles').then(m => ({ default: m.Library })));
const MacroHome = lazy(() => import('./ui/MacroHome').then(m => ({ default: m.MacroHome })));
const TesterHome = lazy(() => import('./ui/Tester').then(m => ({ default: m.TesterHome })));
const Recovery = lazy(() => import('./ui/Firmware').then(m => ({ default: m.FirmwareRecovery })));

type Opened = { session: Session; Workspace: typeof import('./Workspace').Workspace };
type SessionTools = typeof import('./session');

export function App() {
  const [opened, setOpened] = useState<Opened>();
  const [modal, show] = useState<'library' | 'help' | 'recovery' | 'tester' | 'macros' | null>(null);
  const [macro, setMacro] = useState<MacroSource>();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const starting = useRef(false);

  // Invoke the HID picker directly in the click handler, while activation is valid.
  // Delay opening the handle until the workspace is ready to own it.
  async function start<T>(pick: () => Promise<T>, create: (tools: SessionTools, choice: T) =>
    Session | null | Promise<Session | null>, message: string) {
    if (starting.current) return;
    starting.current = true;
    setError(''); setBusy(message);
    try {
      const [choice, tools, { Workspace }] = await Promise.all([pick(), import('./session'), import('./Workspace')]);
      const session = await create(tools, choice);
      if (session) { show(null); setOpened({ session, Workspace }); }
    } catch (e) {
      const detail = messageOf(e);
      show(null);
      setError(/dynamically imported module|module script|importing a module/i.test(detail) ?
        'The editor could not load. Check the connection and reload the app. No controller was opened.' : detail);
    }
    finally { setBusy(''); starting.current = false; }
  }

  const macros = async (file?: File) => {
    if (starting.current) return;
    starting.current = true;
    setError(''); setBusy('Opening macros…');
    try {
      setMacro(file ? { name: file.name, data: await (await import('./macroTransfer')).readMacroFile(file) } : undefined);
      show('macros'); window.scrollTo(0, 0);
    } catch (err) { setError(messageOf(err)); }
    finally { setBusy(''); starting.current = false; }
  };
  const demo = (model?: DemoKey) => start(async () => null,
    tools => tools.connectDemo(new URLSearchParams(location.search).has('forget'), undefined, model), 'Opening demo…');
  const file = (name: string, data: Uint8Array) => start(async () => data, (tools, bytes) => tools.openFile(name, bytes), 'Opening profile…');
  useEffect(() => {
    const model = new URLSearchParams(location.search).get('demo');
    if (model !== null) void demo(demoKey(model));
  }, []);

  useEffect(() => {
    // Prevent an accidental drop from navigating away with a controller open.
    const prevent = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    const dropped = (e: DragEvent) => {
      prevent(e);
      if (opened || modal || document.querySelector('dialog[open]') || !e.dataTransfer?.files.length) return;
      const f = e.dataTransfer.files[0];
      if (/\.mcr$/i.test(f.name)) { void macros(f); return; }
      void start(() => readProfile(f), (tools, bytes) => tools.openFile(f.name, bytes), 'Opening profile…');
    };
    window.addEventListener('dragover', prevent); window.addEventListener('drop', dropped);
    return () => { window.removeEventListener('dragover', prevent); window.removeEventListener('drop', dropped); };
  }, [opened, modal]);

  const close = () => { show(null); setMacro(undefined); };
  if (opened) return <opened.Workspace initial={opened.session} leave={() => setOpened(undefined)}/>;
  if (modal === 'macros') return <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening macro editor…</p>}>
    <MacroHome initial={macro} close={close}/>
  </Suspense></ToolBoundary>;
  if (modal === 'tester') return <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening controller tester…</p>}>
    <TesterHome close={close}/>
  </Suspense></ToolBoundary>;
  return <>
    <Home connect={(device, size) => start(() => device ? Promise.resolve(device) : pickController(),
      (tools, picked) => picked ? tools.connectDevice(picked, size) : null, 'Reading device…')} demo={demo} file={file} macros={macros}
      tester={() => { show('tester'); window.scrollTo(0, 0); }}
      library={() => show('library')} recovery={() => show('recovery')} help={() => show('help')} busy={busy} error={error} setError={setError}/>
    {modal === 'library' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening library…</p>}>
      <Library onClose={close} load={file}/>
    </Suspense></ToolBoundary>}
    {modal === 'recovery' && <ToolBoundary close={close}><Suspense fallback={<p role="status">Opening recovery…</p>}>
      <Recovery close={close}/>
    </Suspense></ToolBoundary>}
    {modal === 'help' && <Help close={close}/>}
  </>;
}
