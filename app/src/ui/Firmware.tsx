import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ExternalLink, FileUp, HardDriveDownload, RotateCcw, Usb } from 'lucide-react';
import { firmwareText, firmwareWord } from '../core/block';
import { requestBootloader } from '../core/bootHid';
import { modelCandidates, openFirmware, type FirmwareChoice, type FirmwareImage, type FirmwareModel } from '../core/firmware';
import { requestStick, webHidAvailable } from '../core/webhid';
import { readDevice, usbLock, type Session } from '../session';
import { recoverFirmware, updateFirmware, updateRefusal, type BootPort } from '../updateFirmware';
import { useOperation, type DeviceActions, type Interact } from './operations';
import { Inventory } from './Recovery';
import { DOWNLOADS, messageOf, Modal, Notice, Toggle } from './shared';

function Picker({ session, selected, choose, disabled }: {
  session?: Session; selected?: FirmwareImage; choose: (v?: FirmwareImage) => void; disabled?: boolean;
}) {
  const [file, show] = useState(''), [error, warn] = useState('');
  const [choice, open] = useState<FirmwareChoice>();
  const [family, filter] = useState('');
  const [busy, reading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const candidates = session ? modelCandidates(session.name, session.productId) : [];
  const families = [...new Set(choice?.models.map(m => m.family))];
  const models = choice?.models.filter(m => !family || (family === 'match' ? candidates.includes(m) : m.family === family));

  async function load(file: File) {
    reading(true); warn(''); choose(); open(undefined); show('');
    try {
      const found = await openFirmware(file);
      show(file.name); open(found);
      filter(candidates.length && found.models.length > 1 ? 'match' : '');
      if (found.models.length === 1) choose(await found.select(found.models[0]));
    } catch (e) { warn(messageOf(e)); }
    finally { reading(false); }
  }

  async function select(model?: FirmwareModel) {
    choose(); warn('');
    if (!model || !choice) return;
    reading(true);
    try { choose(await choice.select(model)); }
    catch (e) { warn(messageOf(e)); }
    finally { reading(false); }
  }

  return <section className="panel firmware-picker">
    <div className="spread"><h3>VKB firmware 2.20.C</h3>
      <a className="link row" target="_blank" rel="noreferrer" href={DOWNLOADS}>Official downloads <ExternalLink size={14}/></a>
    </div>
    <p>Open the original ZIP or a single .vkb file. VKB Unleashed checks its SHA-256 digest locally against the 54 images from VKB’s 2.20.C release.</p>
    <div className="row">
      <input type="file" hidden ref={input} aria-label="Choose firmware file" accept=".zip,.vkb" disabled={busy || disabled}
        onChange={e => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) void load(file);
        }}/>
      <button className="btn" disabled={busy || disabled} onClick={() => input.current?.click()}><FileUp/>{busy ? 'Checking…' : 'Open firmware'}</button>
      {file && <small>{file}</small>}
    </div>
    {choice && choice.models.length > 1 && <>
      <label className="field"><span>Hardware family</span>
        <select value={family} disabled={busy || disabled} onChange={e => { choose(); filter(e.target.value); }}>
          {candidates.length > 0 && <option value="match">Suggested for this controller</option>}
          <option value="">All families</option>
          {families.map(v => <option key={v}>{v}</option>)}
        </select></label>
      <label className="field"><span>Firmware image</span>
        <select value={selected?.model.digest ?? ''} disabled={busy || disabled} onChange={e => void select(models?.find(m => m.digest === e.target.value))}>
          <option value="">Choose the exact model…</option>
          {models?.map(m => <option value={m.digest} key={m.digest}>{m.family} · {m.title}</option>)}
        </select></label>
    </>}
    {selected && <div className="firmware-summary">
      <div className="spread"><b>{selected.model.title}</b><span className="pill ok"><Check size={12}/> Digest matched</span></div>
      <p>{selected.model.family} · {selected.model.pages} records · {selected.model.size.toLocaleString()} bytes</p>
      <details><summary>Image details</summary><p>{selected.model.file}</p><code>SHA-256 {selected.model.digest}</code></details>
    </div>}
    {error && <Notice kind="warn">{error}</Notice>}
  </section>;
}

function BootPicker({ resolve }: { resolve: (port?: BootPort) => void }) {
  const [error, warn] = useState(''), [busy, picking] = useState(false);
  return <>
    <p>The controller has switched USB modes. Select the same physical unit under its VKB bootloader name, with product ID 0915 or 0916.</p>
    <p>Leave the cable connected. If you stop here, use Firmware recovery on the home screen to restart.</p>
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="actions">
      <button className="btn" disabled={busy} onClick={() => resolve()}>Leave in bootloader</button>
      <button className="btn primary" disabled={busy} onClick={async () => {
        warn(''); picking(true);
        try { const port = await requestBootloader(); if (port) resolve(port); }
        catch (e) { warn(messageOf(e)); }
        finally { picking(false); }
      }}><Usb/>Select bootloader</button>
    </div>
  </>;
}

function Confirm({ answer, name, recovery, image }: {
  name: string; recovery: boolean; image?: FirmwareImage; answer: (value: boolean) => void;
}) {
  const [typed, type] = useState('');
  const restart = !image && recovery;
  const exact = image?.model.title ?? 'DEMO';
  const valid = typed.trim().toLowerCase() === exact.toLowerCase();
  return <>
    <p><b>{name}</b> · {recovery ? 'Bootloader identified' : 'Controller identity matched'}</p>
    {restart ? <p>Send a restart command without writing an image. If a previous update was interrupted, the controller may return to bootloader mode.</p> : <>
      <Notice kind="warn">{image ? 'Installing firmware erases the current application and may reset settings. Do not unplug, sleep, close or hide this window until verification finishes.' :
        'Rehearsal only. The simulator will receive synthetic records. No USB device is used.'}</Notice>
      {image && <p>Install <b>{image.model.file}</b> · {image.model.pages} records</p>}
      <label className="firmware-type">Type <b>{exact}</b> to continue
        <input autoComplete="off" aria-label="Confirm firmware model" className="full" spellCheck={false} value={typed} onChange={e => type(e.target.value)}/>
      </label>
    </>}
    <div className="actions">
      <button className="btn" onClick={() => answer(false)}>{recovery ? 'Cancel' : 'Restart without installing'}</button>
      <button className={'btn ' + (restart ? 'primary' : 'risky')} disabled={!restart && !valid} onClick={() => answer(true)}>
        {restart ? 'Restart controller' : image ? 'Erase and install' : 'Run rehearsal'}
      </button>
    </div>
  </>;
}

const confirmUpdate = (interact: Interact, recovery: boolean) => (name: string, image?: FirmwareImage) =>
  interact<boolean>(recovery && !image ? 'Restart this device?' : 'Confirm firmware model',
    answer => <Confirm name={name} recovery={recovery} image={image} answer={answer}/>);

function Risk({ accepted, set, recovery }: { accepted: boolean; set: (v: boolean) => void; recovery?: boolean }) {
  return <>
    <Notice kind="warn">Experimental. Tested with a simulated bootloader. A wrong image or interrupted transfer can leave the controller unusable. {recovery && 'An existing bootloader session cannot back up settings.'}</Notice>
    <p>Check VKB’s hardware guide inside the download. Match the exact base, BlackBox generation, grip, twist and Omni adapter. Close other configuration tools and connect only this controller to a reliable USB port.</p>
    <Toggle label="I checked the hardware variant and understand the risk of losing settings or needing recovery." checked={accepted} set={set}/>
  </>;
}

export function Firmware({ session, changed, actions, after, calibrate }: {
  session: Session; changed: boolean; actions: DeviceActions; after: () => void; calibrate: () => void;
}) {
  const [image, choose] = useState<FirmwareImage>();
  const [accepted, accept] = useState(false);
  const [done, completed] = useState('');
  const demo = session.source === 'demo';
  const refusal = updateRefusal(session, image);
  const start = () => {
    completed(''); accept(false);
    actions.run((progress, repick, interact) => updateFirmware(session, image, progress, repick,
      () => interact<BootPort | undefined>('Reconnect in bootloader mode', resolve => <BootPicker resolve={resolve}/>),
      confirmUpdate(interact, false)), ({ stored, install }) => {
      const message = install ? demo && !image ? 'Rehearsal passed. The simulator verified all 64 records and restarted.' :
        demo ? 'Simulator verified the image and restarted.' : 'Firmware ' + firmwareText(stored) + ' verified after restart.' :
        'Restarted without changing firmware.';
      actions.replace(stored, message);
      completed(message);
      after();
    });
  };
  return <>
    <div className="spread">
      <div><h2>Controller firmware</h2><small>{session.name} · Installed {firmwareText(session.original)}</small></div>
      <span className="pill">{demo ? 'Simulator' : 'ZBootloader 2'}</span>
    </div>
    {done && <Notice kind="ok">{done} Verify your inputs and calibration before flying. <button className="link" onClick={calibrate}>Open calibration <ArrowRight size={14}/></button></Notice>}
    {demo && <Notice>Rehearse an update with synthetic records, or open an official image to simulate its transfer. Nothing is sent to USB.</Notice>}
    <div className="settings-grid firmware-grid">
      <Picker selected={image} session={session} choose={v => { choose(v); accept(false); completed(''); }}/>
      <section className="panel">
        <h3>Update process</h3>
        <ol>
          <li>Check identity, then back up the profile and supported macro bank.</li>
          <li>Switch to bootloader mode and select the same controller.</li>
          <li>Confirm the model, then install and check the firmware checksum.</li>
          <li>Reconnect and read the installed version and profile.</li>
        </ol>
        {session.transport && <Inventory session={session} actions={actions} onChange={() => accept(false)}/>}
        {!demo && <p>Save the verified recovery ZIP. After a firmware change, review settings and recalibrate. A profile from another firmware version may be incompatible.</p>}
        {!demo && session.source === 'device' && <Risk accepted={accepted} set={accept}/>}
        {changed ? <Notice kind="warn">Resolve pending profile or macro edits and disarm game profiles first.</Notice> :
          refusal && <p className="dim">{refusal}</p>}
        <div className="row">
          <button className={'btn ' + (demo ? 'primary' : 'risky')} disabled={!!(changed || refusal || (!demo && !accepted))} onClick={start}>
            <HardDriveDownload/>{demo ? 'Rehearse update' : 'Back up and start bootloader'}
          </button>
          {demo && image && <button className="btn" onClick={() => choose(undefined)}>Use synthetic records</button>}
        </div>
      </section>
    </div>
  </>;
}

const noop = () => {};

export function FirmwareRecovery({ close }: { close: () => void }) {
  const [image, choose] = useState<FirmwareImage>();
  const [accepted, accept] = useState(false);
  const [result, finish] = useState<{ unit: string; version?: number }>();
  const [verified, verify] = useState('');
  const { dialog, busy, run } = useOperation(undefined, noop);
  const unavailable = !webHidAvailable();
  useEffect(() => {
    if (!busy) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [busy]);

  const recover = (selected?: FirmwareImage) => {
    accept(false);
    run(async (progress, _, interact) => {
      const port = await requestBootloader();
      if (port) return recoverFirmware(port, selected, progress, confirmUpdate(interact, true));
    }, data => { if (data) { finish(data); verify(''); } });
  };
  const check = () => {
    if (!result) return;
    run(async progress => {
      const device = await requestStick();
      if (!device) return;
      try {
        progress('Checking the same physical controller…');
        const { block } = await usbLock(() => readDevice(device, result.unit));
        if (result.version && firmwareWord(block) !== result.version) throw new Error('Controller version differs from the installed firmware.');
        return device.name + ' · Firmware ' + firmwareText(block) + ' verified.';
      } finally { await device.close(); }
    }, label => { if (label) verify(label); });
  };
  return <>
    <Modal title="Firmware recovery" locked={busy} wide onClose={close}>
      <p>For VKB controllers already in bootloader mode (USB 231D:0915 or 0916). For a controller that starts normally, connect it and open Firmware to create a backup first.</p>
      {unavailable && <Notice kind="warn">USB recovery needs a desktop Chromium browser or the desktop app.</Notice>}
      {result && (verified ? <Notice kind="ok">{verified} Close this dialog, reconnect and check calibration.</Notice> :
        <Notice>Restart requested{result.version && ' after a successful checksum check'}. Wait for the normal controller to reappear, then select it to confirm.
          <button className="btn" disabled={busy} onClick={check}><Usb/>Verify restart</button>
        </Notice>)}
      <div className="row"><button className="btn" disabled={unavailable || busy} onClick={() => recover()}>
        <RotateCcw/>Restart without an update
      </button></div>
      <Picker selected={image} choose={v => { choose(v); accept(false); }} disabled={busy}/>
      {image && <>
        <Risk accepted={accepted} set={accept} recovery/>
        <div className="actions"><button className="btn risky" disabled={unavailable || busy || !accepted} onClick={() => recover(image)}>
          <Usb/>Choose bootloader for recovery</button></div>
      </>}
    </Modal>
    {dialog}
  </>;
}
