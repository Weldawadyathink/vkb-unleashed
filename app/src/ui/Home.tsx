import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react';
import { Activity, ArrowRight, Cable, ChevronDown, ChevronRight, CircleHelp, Download, FileText, FolderOpen, Gamepad2, ListOrdered, Monitor, Play, Usb } from 'lucide-react';
import { BLOCK_SIZE, formatName, profileSizes, type ProfileSize } from '../core/block';
import { DEMOS, demoKeys, type DemoKey } from '../core/demoCatalog';
import { browserFit, grantedSticks, webHidAvailable } from '../core/webhid';
import { Downloads } from './Downloads';
import { ToolBoundary } from './ToolBoundary';
import { artSize, spot, StickArt } from './StickArt';
import { hexId, Modal, Notice, ProfileFile, range, REPO } from './shared';

const UsbInterfaces = lazy(() => import('./UsbInterfaces').then(module => ({ default: module.UsbInterfaces })));
const Offline = lazy(() => import('./Offline').then(module => ({ default: module.Offline })));

export function Brand() {
  return <span className="brand"><img alt="" src="./mark.svg"/><span>VKB <strong>Unleashed</strong></span></span>;
}

function Blueprint() {
  const [hand, mount] = ['right', 'standard'] as const;
  const { w, h } = artSize(hand, mount);
  const scale = 408 / h, x = 300 - w * scale / 2, y = 23;
  const tags = [
    { key: 'a1', label: 'A1', text: 'MINI-STICK', end: 480, top: 79, left: false },
    { key: 'rapid', label: 'RAP', text: 'RAPID FIRE', end: 116, top: 91, left: true },
    { key: 'trigger', label: 'TRG', text: 'TWO STAGES', end: 116, top: 183, left: true },
    { key: 'en', label: 'DIAL', text: 'ENCODER', end: 478, top: 331, left: false },
    { key: 'sw1', label: 'SW1', text: 'MOMENTARY', end: 478, top: 397, left: false },
  ];

  return <svg viewBox="0 0 600 462" className="blueprint" aria-hidden="true">
    <defs>
      <radialGradient id="artlight"><stop stopColor="#15494c" stopOpacity=".65"/><stop offset="1" stopColor="#102532" stopOpacity="0"/></radialGradient>
      <pattern width="29" height="29" patternUnits="userSpaceOnUse" id="bpgrid">
        <path d="M29 0H0V29" fill="none" stroke="#7298ad" strokeOpacity=".18"/>
      </pattern>
      <radialGradient id="fade"><stop offset=".55" stopColor="white"/><stop offset="1"/></radialGradient>
      <mask id="gridmask"><rect width="600" height="462" fill="url(#fade)"/></mask>
    </defs>
    <rect width="600" height="462" fill="url(#artlight)"/>
    <rect width="600" height="462" fill="url(#bpgrid)" mask="url(#gridmask)"/>
    <g transform="translate(300 225)" fill="none" stroke="#639297" opacity=".48">
      <circle r="180" strokeDasharray="4 6" />
      <circle r="148" opacity=".45" />
      {range(120).map(i => <path key={i} d={i % 10 ? 'M0 -186v4' : 'M0 -193v14'} transform={`rotate(${i * 3})`} />)}
      <path d="M-220 0h440M0 -210v420" strokeDasharray="12 5 2 5"/>
    </g>
    <g transform={`translate(${x} ${y}) scale(${scale})`}><StickArt hand={hand} mount={mount}/></g>
    {tags.map(t => {
      const pos = spot(t.key, hand, mount);
      const ax = x + pos[0] * scale, ay = y + pos[1] * scale;
      const tx = t.end + (t.left ? -4 : 4);
      return <g key={t.key} className="bp-tag">
        <path d={`M${ax} ${ay}L${t.end + (t.left ? 28 : -28)} ${t.top}H${t.end}`}/>
        <circle cx={ax} cy={ay} r="6.5" /><circle cx={ax} cy={ay} r="2.6" fill="currentColor"/>
        <text x={tx} y={t.top - 2} textAnchor={t.left ? 'end' : 'start'}>{t.label}</text>
        <text x={tx} y={t.top + 14} textAnchor={t.left ? 'end' : 'start'} className="bp-label">{t.text}</text>
      </g>;
    })}
  </svg>;
}

export interface HomeProps {
  children?: ReactNode;
  updates?: () => void;
  hasUpdate: boolean;
  connect: (device?: HIDDevice, size?: ProfileSize | 'auto') => void;
  connectGrips: (format: ProfileSize | 'auto') => void;
  dualDemo: () => void;
  demo: (model?: DemoKey) => void;
  batch: (files: File[]) => void;
  file: (name: string, block: Uint8Array) => void;
  library: () => void;
  collection: () => void;
  macros: (file?: File) => void;
  detents: (file?: File) => void;
  v20: (file?: File | 'demo') => void;
  help: () => void;
  tester: () => void;
  firmware: () => void;
  recovery: () => void;
  error: string;
  setError: (message: string) => void;
  busy: string;
}

export function Home({ children, updates, hasUpdate, connect, connectGrips, demo, dualDemo, file, batch, library, collection, macros, detents, v20, help, firmware, recovery, tester, busy, error, setError }: HomeProps) {
  const [devices, setDevices] = useState<HIDDevice[]>([]);
  const [choose, showDemos] = useState(false);
  const [format, selectFormat] = useState<ProfileSize | 'auto'>(BLOCK_SIZE);
  const canDetect = !!window.unleashed?.usbStrings || 'usb' in navigator;
  const [downloads, showDownloads] = useState(() => !window.unleashed && new URLSearchParams(location.search).has('downloads'));
  const [interfaces, showInterfaces] = useState(() => !downloads && new URLSearchParams(location.search).has('usb'));
  const [formats, showFormats] = useState(false);
  const [offline, showOffline] = useState(false);
  const canSaveSite = import.meta.env.PROD && !window.unleashed && isSecureContext &&
    /^https?:$/.test(location.protocol) && 'serviceWorker' in navigator && 'caches' in window;
  const supported = webHidAvailable();
  useEffect(() => {
    if (!supported || interfaces) return;
    let revision = 0;
    const refresh = () => {
      const id = ++revision;
      void grantedSticks().then(list => {
        if (id === revision) setDevices(list.filter(d => !d.opened));
      }).catch(() => { if (id === revision) setDevices([]); });
    };
    void refresh();
    navigator.hid.addEventListener('connect', refresh);
    navigator.hid.addEventListener('disconnect', refresh);
    return () => {
      revision++;
      navigator.hid.removeEventListener('connect', refresh);
      navigator.hid.removeEventListener('disconnect', refresh);
    };
  }, [supported, interfaces]);
  return <div className="home">
    <header className="home-nav"><div>
      <Brand/>
      <nav>
        <button className="btn ghost" onClick={help}><CircleHelp/>Help</button>
        {updates
          ? <button className={'btn ' + (hasUpdate ? 'primary' : 'subtle')} onClick={updates} disabled={!!busy}>
            <Download/>{hasUpdate ? 'Update available' : 'App updates'}</button>
          : window.unleashed ? <a className="btn subtle" href={REPO + '/releases'} target="_blank" rel="noreferrer"><Download/>Releases</a>
          : <button className="btn subtle" onClick={() => showDownloads(true)}><Monitor/>Get desktop app</button>}
      </nav>
    </div></header>
    <main className="home-main">
      {children}
      <div className="hero">
        <div className="hero-copy">
          <div className="eyebrow"><span/>Flight controls</div>
          <h1>Set up your<br/>VKB controller<span>.</span></h1>
          <p>Map buttons, tune response curves and test inputs. Review your changes before writing them to your device.</p>
          <div className="hero-actions">
            <button className="btn primary" onClick={() => connect(undefined, format)} disabled={!supported || !!busy}><Usb/>{busy || 'Connect controller'}</button>
            <div className="choose-demo">
              <button className="btn subtle" onClick={() => demo()} disabled={!!busy}><Play size={16}/> Try the demo</button>
              <button className="btn subtle" disabled={!!busy} aria-label="Choose a demo controller"
                title="Choose a demo controller" aria-haspopup="dialog" onClick={() => showDemos(true)}><ChevronDown/></button>
            </div>
          </div>
          {supported && <p className="usb-hint"><Cable/> Reading leaves settings intact.
            <button className="link" disabled={!!busy} onClick={() => showFormats(true)} aria-haspopup="dialog">
              USB format · {format === 'auto' ? 'Auto' : formatName(format)}<ChevronDown/>
            </button>
            <button className="link" disabled={!!busy} onClick={() => connectGrips(format)} aria-haspopup="dialog">
              Connect two Gladiators<ChevronRight/>
            </button></p>}
          {!supported && <Notice kind="warn">{browserFit() === 'not-chromium' ? 'USB access needs the desktop app or desktop Chrome or Edge.' :
            'WebHID is unavailable. Use the desktop app or open this site over HTTPS in desktop Chrome or Edge.'} You can still open files and try the demo.</Notice>}
          {error && <Notice kind="warn">{error} <button className="link" onClick={help}>Connection help</button> <button className="link" onClick={() => showInterfaces(true)}>Inspect USB</button></Notice>}
        </div>
        <div className="home-art"><Blueprint/></div>
      </div>
      {!!devices.length && <section className="known"><h2>Available controllers</h2>
        <div className="row">{devices.map((device, i) =>
          <button className="btn" key={i} onClick={() => connect(device, format)} disabled={!!busy}>
            <Gamepad2/>{device.productName.trim()} <code>{hexId(device.productId)}</code><ArrowRight/></button>)}</div>
      </section>}
      <div className="home-tools">
        <ProfileFile className="tool-action" label={<><span><b>Open a profile</b><small>Edit a file or review several files and ZIPs</small></span><ChevronRight/></>}
          load={file} batch={batch} macro={macros} detents={detents} v20={v20} disabled={!!busy} onError={setError}/>
        <button className="tool-action" onClick={library} disabled={!!busy}>
          <FolderOpen/><span><b>Profile library</b><small>Profiles and backups</small></span><ChevronRight/>
        </button>
        <button className="tool-action" disabled={!!busy} onClick={() => macros()}>
          <ListOrdered/><span><b>Macro editor</b><small>Create or open .mcr files</small></span><ChevronRight/>
        </button>
        <button className="tool-action" disabled={!!busy} onClick={tester}>
          <Activity/><span><b>Controller tester</b><small>Inputs and USB reports</small></span><ChevronRight/>
        </button>
      </div>
    </main>
    <footer><span>Independent software for VKB devices</span>
      <button className="link" onClick={help}>Getting started</button>
      <button className="link" disabled={!!busy} onClick={collection}>Library backup</button>
      {canSaveSite && <button className="link" disabled={!!busy} onClick={() => showOffline(true)}>Offline use</button>}
      <button className="link" disabled={!!busy} onClick={() => detents()}>New detent database</button>
      <button className="link" disabled={!!busy} onClick={() => showInterfaces(true)}>USB interfaces</button>
      <button className="link" disabled={!!busy} onClick={firmware}>Firmware guide</button>
      <button className="link" disabled={!!busy} onClick={recovery}>Firmware recovery</button>
      <a href={REPO} target="_blank" rel="noreferrer">Source code</a>
      <a href={REPO + '/tree/master/docs'} target="_blank" rel="noreferrer"><FileText size={14}/>Protocol notes</a>
    </footer>
    {interfaces && <ToolBoundary close={() => showInterfaces(false)}><Suspense fallback={<p role="status">Opening USB interfaces…</p>}>
      <UsbInterfaces close={() => showInterfaces(false)}/>
    </Suspense></ToolBoundary>}
    {offline && <ToolBoundary close={() => showOffline(false)}><Suspense fallback={<p role="status">Opening offline settings…</p>}>
      <Offline close={() => showOffline(false)}/>
    </Suspense></ToolBoundary>}
    {downloads && <Downloads close={() => showDownloads(false)}/>}
    {formats && <Modal title="USB profile format" onClose={() => showFormats(false)}>
      <p>Use XT2 for modern controllers or match the size of a .cfg from this device. Your choice applies to the next connection.</p>
      {canDetect && <>
        <button className={'btn format-choice ' + (format === 'auto' ? 'primary' : '')}
          aria-pressed={format === 'auto'} onClick={() => { selectFormat('auto'); showFormats(false); }}>
          Detect from USB<span>Auto</span>
        </button>
        <p className="dim">Check the device’s USB generation before reading settings. {window.unleashed?.usbStrings ?
          'Requires device information access.' : 'Select the same controller in both prompts.'} Older devices may need manual selection.</p>
      </>}
      {profileSizes.map(size => <button key={size} className={'btn format-choice ' + (format === size ? 'primary' : '')}
        aria-pressed={format === size} onClick={() => { selectFormat(size); showFormats(false); }}>
        {formatName(size)} · {size} bytes<span>{size === BLOCK_SIZE ? 'Default' : 'Experimental'}</span>
      </button>)}
      <button className="btn format-choice" onClick={() => { showFormats(false); v20(); }}>
        V20 · 2 × 3072 bytes<span>Open tool</span>
      </button>
      <p className="dim">The app checks the size and checksum before opening the editor. Profiles opened from disk are detected automatically.</p>
    </Modal>}
    {choose && <Modal wide title="Choose a demo controller" onClose={() => showDemos(false)}>
      <p className="dim">Explore the editor with sample profiles. The V20 example is offline. The other demos simulate input. Keep these examples off real hardware.</p>
      <div className="demo-choices">
        <button className="tool-action" onClick={() => { showDemos(false); dualDemo(); }}>
          <span><b>Dual Gladiators</b><small>Two upright NXT EVOs · Premium Space Combat grips</small></span><ChevronRight/>
        </button>
        {demoKeys.map(key => <button key={key} className="tool-action"
          onClick={() => { showDemos(false); demo(key); }}>
          <span><b>{DEMOS[key].name}</b><small>{DEMOS[key].summary}</small></span><ChevronRight/>
        </button>)}
        <button className="tool-action" onClick={() => { showDemos(false); v20('demo'); }}>
          <span><b>NJoy32 V20</b><small>Offline · button chord, encoder and LED rules</small></span><ChevronRight/>
        </button>
      </div>
    </Modal>}
  </div>;
}
