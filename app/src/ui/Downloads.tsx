import { Download, ExternalLink } from 'lucide-react';
import { Modal, REPO } from './shared';

// Pin to a published preview. The package version changes before all files are available.
const release = '0.14.0';
const directory = REPO + '/releases/download/v' + release + '/';
const builds = [
  { id: 'macos', name: 'macOS', arch: [['arm64', 'Apple Silicon'], ['x64', 'Intel Mac']] },
  { id: 'windows', name: 'Windows', arch: [['x64', 'Intel / AMD'], ['arm64', 'Windows on Arm']] },
  { id: 'linux', name: 'Linux', arch: [['x64', 'Intel / AMD'], ['arm64', '64-bit Arm']] },
];

export function Downloads({ close }: { close: () => void }) {
  return <Modal title="Get the desktop app" onClose={close} wide>
    <p><b>VKB Unleashed {release}</b> <span className="pill">Preview</span></p>
    <p>Choose your operating system and processor. Desktop adds game detection, background linking, direct PDF export and optional daily app update checks.</p>
    <div className="downloads">{builds.map(os => <section key={os.id}>
      <h3>{os.name}</h3>
      {os.arch.map(([arch, label]) => {
        const suffix = os.id + '-' + arch + (os.id === 'linux' ? '.tar.gz' : '.zip');
        const filename = 'VKB-Unleashed-' + release + '-' + suffix;
        return <a key={arch} className="download-link" href={directory + filename} rel="noreferrer"
          aria-label={'Download ' + os.name + ' for ' + label} title={filename}>
          <Download size={17}/><span><b>{label}</b><small>{suffix}</small></span>
        </a>;
      })}
    </section>)}</div>
    <p>Ubuntu 24.04 may block this portable Linux build. Use the web app if the Chromium sandbox cannot start.</p>
    <p>Extract the archive before opening the app. For M-series Macs, choose Apple Silicon and move the app to Applications. These builds have no publisher signature or Apple notarization. The operating system may block them.</p>
    <div className="row">
      <a className="btn" href={REPO + '/releases/tag/v' + release} target="_blank" rel="noreferrer"><ExternalLink/>Release notes</a>
      <a className="link" href={directory + 'SHA256SUMS.txt'} target="_blank" rel="noreferrer">SHA-256 checksums</a>
      <a className="link" href={REPO + '/releases'} target="_blank" rel="noreferrer">All releases</a>
    </div>
  </Modal>;
}
