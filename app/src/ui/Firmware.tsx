import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, ExternalLink, FileUp, HardDriveDownload, RotateCcw, Usb } from 'lucide-react';
import { BLOCK_SIZE, firmwareText, firmwareWord, formatFirmware, formatName, profileSizes, type ProfileSize } from '../core/block';
import { requestBootloader } from '../core/bootHid';
import { DEVELOPER_VERSION, modelCandidates, openFirmware, type FirmwareChoice, type FirmwareImage, type FirmwareModel } from '../core/firmware';
import { firmwareGuides, guidedModels, hardwareNote, mounts } from '../core/firmwareGuide';
import { requestStick, webHidAvailable, type WebHidTransport } from '../core/webhid';
import { readDevice, usbLock, type Session } from '../session';
import { readRestartGeneration } from '../usbMetadata';
import { recoverFirmware, restartSize, updateFirmware, updateRefusal, type BootPort } from '../updateFirmware';
import { useOperation, type DeviceActions, type Interact } from './operations';
import { Inventory } from './Recovery';
import { DOWNLOADS, messageOf, Modal, Notice, Toggle } from './shared';

const emptyGuide = { family: -1, variant: -1, mount: -1 };

function GuideStep({ label, options, value, set, disabled }: {
  label: string; options: string[]; value: number; set: (v: number) => void; disabled?: boolean;
}) {
  return <label className="field"><span>{label}</span>
    <select disabled={disabled} value={value} onChange={e => set(Number(e.target.value))}>
      <option value={-1}>Choose…</option>
      {options.map((name, i) => <option key={name} value={i}>{name}</option>)}
    </select></label>;
}

function Picker({ session, selected, choose, disabled }: {
  session?: Session; selected?: FirmwareImage; choose: (v?: FirmwareImage) => void; disabled?: boolean;
}) {
  const [file, show] = useState(''), [error, warn] = useState('');
  const [choice, open] = useState<FirmwareChoice>();
  const [family, filter] = useState('');
  const [guide, identify] = useState(emptyGuide);
  const step = firmwareGuides[guide.family], variant = step?.options[guide.variant];
  const note = selected && hardwareNote(selected.model);
  const [busy, reading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const candidates = session ? modelCandidates(session.name, session.productId, undefined, session.capability?.platform) : [];
  const families = [...new Set(choice?.models.map(m => m.family))];
  const models = family === 'guide' && choice
    ? guidedModels(choice.models, guide.family, guide.variant, guide.mount)
    : choice?.models.filter(m => !family || (family === 'match' ? candidates.includes(m) : m.family === family));

  function changeGuide(next = emptyGuide) {
    choose(); warn(''); identify(next);
  }

  async function load(file: File) {
    reading(true); changeGuide(); open(undefined); show('');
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
    <div className="spread"><h3>Choose VKB firmware</h3>
      <a className="link row" target="_blank" rel="noreferrer" href={DOWNLOADS}>Official downloads <ExternalLink size={14}/></a>
    </div>
    <p>Open VKB’s 2.20.C ZIP or a single .vkb file. The app checks its SHA-256 locally against 54 release images and 57 developer images (2.22.9).</p>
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
        <select value={family} disabled={busy || disabled} onChange={e => { changeGuide(); filter(e.target.value); }}>
          {candidates.length > 0 && <option value="match">Suggested for this controller</option>}
          <option value="guide">Identify by hardware</option>
          <option value="">All families</option>
          {families.map(v => <option key={v}>{v}</option>)}
        </select></label>
      {family === 'guide' && <>
        <GuideStep label="Device family" options={firmwareGuides.map(v => v.name)} disabled={busy || disabled}
          value={guide.family} set={family => changeGuide({ ...emptyGuide, family })}/>
        {step && <GuideStep label={step.question} options={step.options.map(v => v.name)} disabled={busy || disabled}
          value={guide.variant} set={variant => changeGuide({ ...guide, variant, mount: -1 })}/>}
        {variant && <>
          <p>{variant.note}</p>
          {guide.family === 0 && <GuideStep label="Grip connection" options={mounts} disabled={busy || disabled}
            value={guide.mount} set={mount => changeGuide({ ...guide, mount })}/>}
        </>}
      </>}
      <label className="field"><span>Firmware image</span>
        <select value={selected?.model.digest ?? ''} disabled={busy || disabled || !models?.length} onChange={e => void select(models?.find(m => m.digest === e.target.value))}>
          <option value="">Choose the exact model…</option>
          {models?.map(m => <option value={m.digest} key={m.digest}>{m.title}{!family && ' · ' + m.family}</option>)}
        </select></label>
    </>}
    {selected && <div className="firmware-summary">
      <div className="spread"><b>{selected.model.title}</b><span className="pill ok"><Check size={12}/> Digest matched</span></div>
      <p>Firmware {formatFirmware(selected.version)} · {selected.model.family} · {selected.model.pages} records · {selected.model.size.toLocaleString()} bytes</p>
      {note && <p>{note}</p>}
      {selected.version === DEVELOPER_VERSION && <Notice kind="warn">
        Developer firmware. Confirm that this build supports your hardware and profile format before installing.
        {selected.model.title.endsWith('Unified MD') && ' This is the Unified MD variant. Check your intended BlackBox operating mode.'}
      </Notice>}
      {session?.source === 'device' && !candidates.length && <Notice kind="warn">This controller has no automatic family match. Check the exact hardware and model before proceeding.</Notice>}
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

function CheckFormat({ device, version, resolve }: {
  device: WebHidTransport; version?: number; resolve: (size?: number) => void;
}) {
  const [checking, wait] = useState(false);
  const [error, warn] = useState('');
  const check = async () => {
    wait(true); warn('');
    try { resolve(restartSize(await readRestartGeneration(device), version)); }
    catch (err) { warn(messageOf(err)); wait(false); }
  };
  return <>
    <p>Check the USB generation of <b>{device.name}</b> before reading its settings. A firmware change can change the profile size.</p>
    {!window.unleashed?.usbStrings && <p>Choose the same controller in the USB prompt. Connect one controller of this model at a time.</p>}
    {error && <Notice kind="warn">{error}</Notice>}
    <div className="actions">
      <button className="btn" disabled={checking} onClick={() => resolve()}>Check later</button>
      <button className="btn primary" disabled={checking} onClick={() => void check()}><Usb/>Read new USB format</button>
    </div>
  </>;
}

const afterUpdate = (interact: Interact) => async (device: WebHidTransport, version?: number) => {
  const size = await interact<number | undefined>('Check profile format after restart',
    resolve => <CheckFormat device={device} version={version} resolve={resolve}/>);
  if (!size) throw new Error('Restart verification cancelled. Reconnect to check firmware and settings before making changes.');
  return size;
};

function Confirm({ answer, name, recovery, image, demo }: {
  name: string; recovery: boolean; demo: boolean; image?: FirmwareImage; answer: (value: boolean) => void;
}) {
  const [typed, type] = useState('');
  const restart = !image && recovery;
  const exact = image?.model.title ?? 'DEMO';
  const valid = typed.trim().toLowerCase() === exact.toLowerCase();
  return <>
    <p><b>{name}</b> · {recovery ? 'Bootloader identified' : 'Controller identity matched'}</p>
    {restart ? <p>Send a restart command without writing an image. If a previous update was interrupted, the controller may return to bootloader mode.</p> : <>
      {demo ? <Notice>Rehearsal only. The simulator will receive {image ? 'the selected image' : 'synthetic records'}. No USB device is used.</Notice> :
        <Notice kind="warn">Installing firmware erases the current application and may reset settings. Do not unplug, sleep, close or hide this window until verification finishes.</Notice>}
      {image && <p>{demo ? 'Rehearse with' : 'Install'} <b>{image.model.file}</b> · {image.model.pages} records
        {image.version === DEVELOPER_VERSION && ' · Developer firmware'}</p>}
      <label className="firmware-type">Type <b>{exact}</b> to continue
        <input autoComplete="off" aria-label="Confirm firmware model" className="full" spellCheck={false} value={typed} onChange={e => type(e.target.value)}/>
      </label>
    </>}
    <div className="actions">
      <button className="btn" onClick={() => answer(false)}>{recovery ? 'Cancel' : 'Restart without installing'}</button>
      <button className={'btn ' + (restart || demo ? 'primary' : 'risky')} disabled={!restart && !valid} onClick={() => answer(true)}>
        {restart ? 'Restart controller' : demo ? 'Run rehearsal' : 'Erase and install'}
      </button>
    </div>
  </>;
}

const confirmUpdate = (interact: Interact, recovery: boolean, demo = false) => (name: string, image?: FirmwareImage) =>
  interact<boolean>(recovery && !image ? 'Restart this device?' : 'Confirm firmware model',
    answer => <Confirm name={name} recovery={recovery} demo={demo} image={image} answer={answer}/>);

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
      confirmUpdate(interact, false, demo), afterUpdate(interact)), ({ stored, install }) => {
      const message = install ? demo && !image ? 'Rehearsal passed. The simulator verified all 64 records and restarted.' :
        demo ? 'Rehearsal passed. The simulator verified the image. Its installed version is unchanged.' : 'Firmware ' + firmwareText(stored) + ' verified after restart.' :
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
    {demo && <Notice>Rehearse an update with synthetic records, or open a verified image to simulate its transfer. Nothing is sent to USB.</Notice>}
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
        {session.transport && session.original.length !== BLOCK_SIZE && <Notice kind="warn">
          Classic and XT updates are experimental. Verify that your controller uses the 0915 or 0916 bootloader. Other bootloaders require VKB’s recovery tools.
          After installation, choose the same device to check its new profile format.
        </Notice>}
        {session.transport && <Inventory session={session} actions={actions} onChange={() => accept(false)}/>}
        {!demo && <p>Save the verified recovery ZIP. After the update, check calibration. Compare your backup in Profile library to rebuild compatible settings on the new firmware.</p>}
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
  const [format, chooseFormat] = useState<ProfileSize | 'auto'>(BLOCK_SIZE);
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
    run(async (progress, _, interact) => {
      const device = await requestStick();
      if (!device) return;
      try {
        progress('Checking the same physical controller…');
        const { block } = await usbLock(async () => {
          const size = format === 'auto' ? await afterUpdate(interact)(device, result.version) : format;
          return readDevice(device, result.unit, { size });
        });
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
          <label className="field">Profile format after restart
            <select value={format} disabled={busy} onChange={e => chooseFormat(e.target.value === 'auto' ? 'auto' : Number(e.target.value) as ProfileSize)}>
              <option value="auto">Detect from USB</option>
              {profileSizes.map(n => <option value={n} key={n}>{formatName(n)} · {n} bytes</option>)}
            </select>
          </label>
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
