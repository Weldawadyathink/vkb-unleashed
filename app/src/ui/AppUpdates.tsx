import { useState } from 'react';
import { Download, ExternalLink, FolderOpen, LoaderCircle, RefreshCw } from 'lucide-react';
import { Modal, Notice, REPO, Toggle } from './shared';

function platform({ os, cpu, suffix }: DesktopUpdateState['target']) {
  if (os === 'macos') return cpu === 'arm64' ? 'macOS · Apple Silicon' : 'macOS · Intel Mac';
  return (os === 'windows' ? 'Windows' : suffix?.endsWith('.deb') ? 'Debian / Ubuntu' : 'Linux') + ' · ' + (cpu === 'arm64' ? 'ARM64' : 'x64');
}

export function AppUpdates({ state, close, set }: {
  state?: DesktopUpdateState; close: () => void; set: (next: DesktopUpdateState) => void;
}) {
  const api = window.unleashed!.updates!;
  const [message, warn] = useState('');
  const [saving, wait] = useState<{ automatic: boolean; previews: boolean }>();
  const progress = state?.progress, downloading = progress !== undefined;
  const busy = state?.checking || downloading || !!saving;
  const update = state?.latest;
  const deb = state?.target.suffix?.endsWith('.deb');
  const saved = !!state?.downloaded && state.downloaded === update?.name;
  async function run(action: () => Promise<DesktopUpdateState>) {
    warn('');
    try { set(await action()); }
    catch { warn('The desktop update service is unavailable. Open GitHub Releases to check manually.'); }
  }
  async function preferences(automatic: boolean, previews: boolean) {
    wait({ automatic, previews });
    try { await run(() => api.preferences(automatic, previews)); }
    finally { wait(undefined); }
  }

  return <Modal title="App updates" onClose={close} locked={downloading}>
    {state && <>
      <div className="spread">
        <div><h3>VKB Unleashed {state.version}</h3>
          <small>{platform(state.target)}{state.target.native && ' · Running x64 in translation'}</small></div>
        <button className="btn" disabled={busy} onClick={() => run(api.check)}>
          {state.checking ? <LoaderCircle className="spin"/> : <RefreshCw/>}{state.checking ? 'Checking…' : 'Check for updates'}
        </button>
      </div>
      {!!state.checked && <small>Last successful check · {new Date(state.checked).toLocaleString()}</small>}
      {state.error && <Notice kind="warn">{state.error}</Notice>}
      {state.available && update ? <section className="app-release">
        <div className="spread">
          <h3>{state.target.native && update.version === state.version ? 'Native build available' : 'Version ' + update.version + ' available'}</h3>
          <span className="pill">{update.preview ? 'Preview' : 'Stable'}</span>
        </div>
        {update.name && update.size ? <>
          <p>{update.name} · {(update.size / (1024 * 1024)).toFixed(1)} MiB</p>
          {downloading ? <>
            <div className="spread"><b role="status">{typeof progress === 'number' ? 'Downloading · ' + progress + '%' :
              progress === 'verifying' ? 'Verifying SHA-256…' : 'Preparing download…'}</b>
              <button className="btn" onClick={() => run(api.cancel)}>Cancel download</button></div>
            <progress aria-label="Update download" max={100} value={typeof progress === 'number' ? progress : undefined}/>
          </> : saved ? <>
            <Notice kind="ok">Saved in Downloads. Size and SHA-256 verified.</Notice>
            <button className="btn primary" onClick={() => run(api.reveal)}><FolderOpen/>Show in folder</button>
            <p>Finish any controller operations, save your work and quit the app. {deb ?
              'Open the .deb file with your package manager to upgrade VKB Unleashed.' :
              state.target.os === 'macos' ? 'Extract the archive and move VKB Unleashed.app to Applications. The Mac app is ad hoc signed and is not notarized.' :
                'Extract the new archive. Keep the new folder together and launch the app from there.'}</p>
          </> : <>
            <button className="btn primary" disabled={busy} onClick={() => run(api.download)}><Download/>Download and verify</button>
            <p>The {deb ? 'package' : 'archive'} will be saved in Downloads. Installation is manual. This app won’t quit or replace itself.</p>
          </>}
          <details><summary>GitHub {deb ? 'package' : 'archive'} checksum</summary><code>{update.digest}</code></details>
        </> : <p>A verified {deb ? 'package' : 'archive'} for this platform is unavailable. Check the release notes.</p>}
        <button className="link row" onClick={() => run(api.notes)}>Release notes <ExternalLink size={14}/></button>
      </section> : !!state.checked && !state.checking && !state.error && (update
        ? <Notice kind="ok">You’re up to date. The latest published version is {update.version}.</Notice>
        : <Notice>{state.previews ? 'No releases found.' : 'No stable releases found. Enable previews to check early builds.'}</Notice>)}
      {state.failure && <Notice kind="warn">{state.failure}</Notice>}
      <div className="update-prefs">
        <Toggle label="Check automatically once a day" checked={saving?.automatic ?? state.automatic} disabled={busy}
          set={on => preferences(on, state.previews)}/>
        <Toggle label="Include preview releases" checked={saving?.previews ?? state.previews} disabled={busy}
          set={on => preferences(state.automatic, on)}/>
        <small>Checks contact GitHub while the app is open. No controller details, profiles or game names are sent. Downloads start only when you choose them.</small>
      </div>
    </>}
    {!state && <p>Waiting for the desktop update service…</p>}
    {message && <Notice kind="warn">{message}</Notice>}
    <div className="row"><a className="link row" target="_blank" rel="noreferrer" href={REPO + '/releases'}>GitHub Releases <ExternalLink size={14}/></a></div>
  </Modal>;
}
