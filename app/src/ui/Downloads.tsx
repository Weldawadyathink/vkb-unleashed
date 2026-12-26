import { Download, ExternalLink } from 'lucide-react';
import { Modal, REPO } from './shared';

// Pin to a published preview. The package version changes before all files are available.
const release = '0.22.0';
const directory = REPO + '/releases/download/v' + release + '/';
const builds = [
  { id: 'macos', ext: 'zip', name: 'macOS', arch: [['arm64', 'Apple Silicon'], ['x64', 'Intel Mac']] },
  { id: 'windows', ext: 'zip', name: 'Windows', arch: [['x64', 'Intel / AMD'], ['arm64', 'Windows on Arm']] },
  { id: 'linux', ext: 'deb', name: 'Debian / Ubuntu', arch: [['x64', 'Intel / AMD'], ['arm64', '64-bit Arm']] },
  { id: 'linux', ext: 'tar.gz', name: 'Portable Linux', arch: [['x64', 'Intel / AMD'], ['arm64', '64-bit Arm']] },
];

export function Downloads({ close }: { close: () => void }) {
  return <Modal title="Get the desktop app" onClose={close} wide>
    <p><b>VKB Unleashed {release}</b> <span className="pill">Preview</span></p>
    <p className="note warn"><b>Multi-slot controllers</b> · Avoid manual and automatic profile writes with this preview. Use the updated web app or wait for desktop 0.24. A previous USB session could leave a spare slot selected.</p>
    <p>Choose your operating system and processor. Desktop adds game detection, background linking, direct PDF export and optional daily app update checks.</p>
    <div className="downloads">{builds.map(os => <section key={os.name}>
      <h3>{os.name}</h3>
      {os.arch.map(([arch, label]) => {
        const suffix = os.id + '-' + arch + '.' + os.ext;
        const filename = 'VKB-Unleashed-' + release + '-' + suffix;
        return <a key={arch} className="download-link" href={directory + filename} rel="noreferrer"
          aria-label={'Download ' + os.name + ' for ' + label} title={filename}>
          <Download size={17}/><span><b>{label}</b><small>{suffix}</small></span>
        </a>;
      })}
    </section>)}</div>
    <p>Install the <b>.deb</b> with your package manager on Debian or Ubuntu. Ubuntu 24.04 may block portable builds. For other systems, extract the archive first. On a Mac, move the app to Applications.</p>
    <p>These previews have no publisher signature or Apple notarization. Your operating system may block them.</p>
    <div className="row">
      <a className="btn" href={REPO + '/releases/tag/v' + release} target="_blank" rel="noreferrer"><ExternalLink/>Release notes</a>
      <a className="link" href={directory + 'SHA256SUMS.txt'} target="_blank" rel="noreferrer">SHA-256 checksums</a>
      <a className="link" href={REPO + '/releases'} target="_blank" rel="noreferrer">All releases</a>
    </div>
  </Modal>;
}
