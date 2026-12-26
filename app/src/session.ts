import { BLOCK_SIZE, CLASSIC_SIZE, XT_SIZE, blockCrcOk, cfgEncrypt, descriptorSize, DiffRun, diffBlocks, firmwareWord, hasProfileSelector, isProfileSize, loadBlockFile, looksLikeBlock, NG_RECORD, withFixedCrc, transferRefusal, writeRefusal } from './core/block';
import { detentWriteRefusal } from './core/detentGuard';
import { activeRestriction } from './core/activeSlot';
import { fromHex, hex } from './core/bytes';
import { saveBackup } from './core/library';
import { requestSections, selectProfile } from './core/commands';
import { DEVICE_SECTIONS, firmwareMask } from './core/sections';
import { MockStick } from './core/mock';
import { DEMOS, type DemoKey } from './core/demoCatalog';
import type { Capability } from './core/metadata';
import type { LayoutHints } from './core/wiring';
import { sleep, STATUS_OK, Stick, Transport, WRITE_STATUS } from './core/protocol';
import { grantedSticks, openGranted, requestStick, WebHidTransport } from './core/webhid';

export type Source = 'device' | 'demo' | 'file';

export interface Session {
  source: Source;
  name: string;
  original: Uint8Array;
  transport?: Transport;
  productId?: number;
  capability?: Capability;
  /** A descriptor read returned a different version. Only a matching info read can clear it. */
  usbVersionMismatch?: boolean;
  labels?: Map<number, string>;
  /** Local contact names are separate from USB labels and profile bytes. */
  names?: ReadonlyMap<number, string>;
  layout?: LayoutHints;
  /** A file has no USB generation details for choosing its detent format. */
  offlineDetents?: import('./core/detents').Throttle;
  /** Untouched legacy USB read with no verified internal checksum. Offline workspaces only. */
  unverifiedRead?: Uint8Array;
  /** A slot command may have left the device addressing an alternate configuration. */
  slotPending?: boolean;
  maskPending?: boolean;
  /** Failed selection, start or finish could leave the firmware waiting for a calibration step. */
  calibrationPending?: boolean;
  /** Local digest of the hardware UID. The serial itself never leaves the transport layer. */
  unit?: string;
  /** Simulate a browser losing the device grant on reboot. */
  forgets?: boolean;
  checked?: Checked;
  late?: { ok: boolean; writtenAt: Date };
}

export interface Checked { at: Date; how: 'read' | 'write' | 'check'; ok: boolean }
export type Repick = () => Promise<Transport>;
export type Progress = (step: string) => void;
export { grantedSticks };

const inUse = new WeakSet<Transport>();

export async function usbLock<T>(work: () => Promise<T>) {
  if (typeof navigator === 'undefined' || !navigator.locks) return work();
  return navigator.locks.request('vkb-unleashed:usb', { ifAvailable: true }, lock => {
    if (!lock) throw new Error('Another operation is using the controller. Wait for it to finish.');
    return work();
  });
}

/** A sequence of feature reports is one transaction. Inputs may continue during it. */
export async function exclusive<T>(session: Session, work: () => Promise<T>, peer?: Session): Promise<T> {
  const t = session.transport, second = peer?.transport;
  if (!t || session.source === 'file' || (peer && (!second || peer.source === 'file')))
    throw new Error('Connect a controller first.');
  const busy = 'Another operation is using the controller. Wait for it to finish.';
  if (inUse.has(t) || (second && inUse.has(second))) throw new Error(busy);
  inUse.add(t);
  if (second) inUse.add(second);
  try {
    return await (session.source === 'device' ? usbLock(work) : work());
  } finally {
    inUse.delete(t);
    if (second) inUse.delete(second);
  }
}

async function identify(token: Uint8Array) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', token.slice(0, 12))), '');
}

interface ReadOptions { target?: 'flash' | 'ram'; restorePrimary?: boolean; size?: number }
async function fetchDevice(t: Transport, expected: string | undefined, { size, target, restorePrimary }: ReadOptions) {
  const stick = new Stick(t, size);
  const token = await stick.readToken();
  const unit = t instanceof MockStick && !globalThis.crypto?.subtle ? 'demo-' + hex(token, '') : await identify(token);
  if (expected && expected !== unit) throw new Error('This is a different physical controller. Select the original device.');
  if (restorePrimary && expected) await selectProfile(t, token, 0);
  const block = await stick.readBlock(token, target);
  return { stick, token, unit, block };
}

function requireVerified(block: Uint8Array) {
  if (!looksLikeBlock(block) || !blockCrcOk(block))
    throw new Error('Invalid configuration header or checksum. This device may use a different generation of NJoy32.');
}

export async function readDevice(t: Transport, expected?: string, options: ReadOptions = {}) {
  const result = await fetchDevice(t, expected, options);
  requireVerified(result.block);
  return result;
}

export interface LegacyCapture { name: string; raw: Uint8Array }

/** The legacy read handler does not require XT2's internal checksum. Never
 * return an identity or a live device for the unverified inspection path. */
export async function initialRead(t: Transport, size: number, version?: number, inspect = false) {
  const { unit, block, stick, token } = await fetchDevice(t, undefined, { size });
  if (version && version !== firmwareWord(block))
    throw new Error('The USB firmware version and configuration disagree. Check the selected controller.');
  if (inspect && (size === CLASSIC_SIZE || size === XT_SIZE) && !blockCrcOk(block) &&
    looksLikeBlock(block) && block[2] !== 0 && block[2] !== 255 && [1, 2].includes(block[9] >> 4)) {
    // Each independent transfer must pass the HID CRC and contain the same
    // bytes, including the four bytes that older firmware may use differently.
    const second = await fetchDevice(t, unit, { size });
    if (!block.every((v, i) => v === second.block[i]))
      throw new Error('The two legacy reads differ. Close other utilities and check the controller before trying again.');
    return { raw: block } as const;
  }
  requireVerified(block);
  // A late check continues an earlier write. The first read could be from
  // a spare left selected after the session was interrupted.
  const pending = pendingWrite(size, unit);
  let stored = block;
  if (pending && hasProfileSelector(block)) {
    await selectProfile(t, token, 0);
    stored = await stick.readBlock(token);
    requireVerified(stored);
    if (firmwareWord(stored) !== firmwareWord(block))
      throw new Error('The primary profile uses a different firmware version. Check the selected controller.');
  }
  const late = pending ? settleUnchecked(stored, unit) : undefined;
  return { unit, block: stored, late } as const;
}

export function inspectLegacy(capture: LegacyCapture): Session {
  return { source: 'file', name: capture.name + ' (unverified)', original: withFixedCrc(capture.raw), unverifiedRead: capture.raw.slice() };
}

type DetectFormat = (transport: WebHidTransport) => Promise<Capability | null>;

export async function connectDevice(existing?: HIDDevice, format: number | DetectFormat = BLOCK_SIZE,
  offerLegacy?: (capture: LegacyCapture) => void): Promise<Session | null> {
  const transport = existing ? await openGranted(existing) : await requestStick();
  if (!transport) return null;
  const session: Session = { source: 'device', name: transport.name, original: new Uint8Array(), transport, productId: transport.productId };
  try {
    let size: number;
    if (typeof format === 'number') size = format;
    else {
      // Require positive identification before any HID feature command.
      // The USB chooser needs a gesture, so wait outside the controller lock.
      const info = await format(transport);
      if (!info) { await transport.close(); return null; }
      const detected = descriptorSize(info.generation);
      if (detected === NG_RECORD)
        throw new Error('This device reports V20. Choose USB format → V20 to read its two records.');
      if (!detected || !isProfileSize(detected))
        throw new Error('No recognized USB generation. Choose USB format and match the size of a known .cfg file.');
      session.capability = info;
      size = detected;
    }
    const response = await exclusive(session, () => initialRead(transport, size, session.capability?.version, !!offerLegacy));
    if (response.raw) {
      await transport.close();
      offerLegacy?.({ name: transport.name, raw: response.raw });
      return null;
    }
    const { block, unit } = response;
    return { ...session, unit, original: block, checked: { at: new Date(), how: 'read', ok: true }, late: response.late };
  } catch (e) {
    await transport.close();
    throw e;
  }
}

export async function connectDemo(forgets = false, initial?: Uint8Array, model: DemoKey = 'gladiator'): Promise<Session> {
  const { name, pid, id } = DEMOS[model];
  const defaults = id ? (await import('./core/demoProfiles')).demoProfile(model) : {};
  const transport = new MockStick({ restartMs: 650, block: initial, unitId: id, model, ...defaults });
  const { block, unit } = await readDevice(transport, undefined, { size: initial?.length });
  const alternate = block.slice();
  if (model === 'rudder') alternate[0x3f] ^= 1;
  else alternate[0x20c + 9 * 2] = 0x8b;
  if (block.length === BLOCK_SIZE) transport.slots.set(2, withFixedCrc(alternate));
  return { source: 'demo', name, original: block, unit, transport, forgets, productId: pid,
    labels: model === 'rudder' ? transport.labels : undefined,
    checked: { at: new Date(), how: 'read', ok: true } };
}

export function openFile(name: string, data: Uint8Array): Session {
  return { source: 'file', name, original: loadBlockFile(data) };
}

export const sameConfig = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((x, i) => (i >= 4 && i < 8) || x === b[i]);

export function usbConflict(session: Session) {
  const info = session.capability;
  if (session.usbVersionMismatch || (info?.version && info.version !== firmwareWord(session.original)))
    return 'The USB firmware version and configuration disagree. Read device info again or reconnect the controller.';
  if (info?.generation) {
    const reported = descriptorSize(info.generation);
    if (!reported) return 'Unrecognized USB generation. Check the controller model and firmware before changing settings.';
    if (reported !== session.original.length)
      return 'The USB generation and profile size disagree. Reconnect with the correct format.';
  }
  return '';
}

export function pendingOperation(session: Session) {
  if (session.calibrationPending) return 'Calibration was interrupted. Power cycle the controller and reopen the workspace before sending commands.';
  if (session.maskPending) return 'A previous section mask is unconfirmed. Restart and reconnect before writing.';
  if (session.slotPending) return 'The primary profile needs verification. Restart the controller and use Check device.';
  return usbConflict(session);
}

/** Check the unit and transport before addressing a slot or changing settings. */
async function currentRead(session: Session) {
  if (!session.transport || session.source === 'file') throw new Error('No controller connected.');
  if (session.source === 'device' && !session.unit) throw new Error('Reconnect to identify this controller.');
  const pending = pendingOperation(session);
  if (pending) throw new Error(pending);
  const { transport, unit, original } = session;
  // A physical switch can activate another profile while the app holds the
  // USB lock, e.g. during backup or user input. Check again before committing.
  const assertCurrent = () => {
    if (session.transport !== transport || session.unit !== unit || session.original !== original)
      throw new Error('The controller changed during the check. No settings were written.');
    const restriction = usbConflict(session) || activeRestriction(transport);
    if (restriction) throw new Error(restriction);
  };
  assertCurrent();
  const size = original.length;
  const read = await readDevice(transport, unit, { size });
  assertCurrent();
  return { ...read, assertCurrent };
}

/** Never recover from a failed preflight by writing to another interface with the same product name. */
export async function preflight(session: Session) {
  const read = await currentRead(session);
  read.assertCurrent();
  if (!sameConfig(read.block, session.original)) {
    session.checked = { at: new Date(), how: 'check', ok: false };
    throw new Error('The configuration changed since it was read. Check the controller and review the new settings before writing.');
  }
  return read;
}

/** An interrupted utility can leave a spare selected, even when the running
 * slot is 0. Compare a fresh, explicitly addressed read before trusting a
 * backup or changing settings. Call while holding the USB transaction. */
async function primaryRead(session: Session, checked: Awaited<ReturnType<typeof currentRead>>) {
  const { stick, token, assertCurrent } = checked;
  assertCurrent();
  session.slotPending = true;
  session.checked = { at: new Date(), how: 'check', ok: false };
  await selectProfile(stick.transport, token, 0);
  assertCurrent();
  const primary = await stick.readBlock(token);
  requireVerified(primary);
  assertCurrent();
  return primary;
}

export async function verifyPrimary(session: Session, checked: Awaited<ReturnType<typeof preflight>>) {
  checked.assertCurrent();
  if (!hasProfileSelector(session.original)) return checked.block;
  const primary = await primaryRead(session, checked);
  checked.assertCurrent();
  if (!sameConfig(primary, session.original))
    throw new Error('The primary profile differs from the last read. Use Check device and review the controller settings before writing.');
  session.slotPending = false;
  session.checked = { at: new Date(), how: 'check', ok: true };
  return primary;
}

/** Explicit comparison only. Unlike a write preflight, this can show a
 * difference without trusting the previously selected slot as the primary. */
export async function checkPrimary(session: Session) {
  return exclusive(session, async () => {
    if (!session.unit || !hasProfileSelector(session.original))
      throw new Error('Check primary slot requires an identified XT2 controller with slot support.');
    const selected = await currentRead(session);
    selected.assertCurrent();
    const mismatch = writeRefusal(session.original, selected.block);
    if (mismatch) throw new Error(mismatch);
    const stored = await primaryRead(session, selected);
    selected.assertCurrent();
    const changed = writeRefusal(session.original, stored);
    if (changed) throw new Error(changed);
    session.slotPending = false;
    session.checked = { at: new Date(), how: 'check', ok: sameConfig(session.original, stored) };
    return { stored, differentSelection: !sameConfig(selected.block, stored) };
  });
}

export async function backUp(session: Session, reason: string) {
  if (session.source !== 'device') return;
  const entry = await saveBackup(session, session.original, reason);
  download(backupName(session), entry.file);
}

export async function applyToStick(session: Session, next: Uint8Array, progress: Progress, repick?: Repick,
  { confirmGame, mask = DEVICE_SECTIONS }: { confirmGame?: () => Promise<boolean>; mask?: number } = {}): Promise<Uint8Array> {
  const refusal = transferRefusal(session.original, next) || detentWriteRefusal(session.productId, session.original, next);
  if (refusal) throw new Error(refusal);
  if (confirmGame && session.original.length !== BLOCK_SIZE) throw new Error('Automatic switching requires an XT2 profile.');
  if (session.maskPending) throw new Error('A previous section mask is unconfirmed. Restart and reconnect before writing.');
  const wanted = withFixedCrc(next);
  if (sameConfig(wanted, session.original)) throw new Error('No changes to write.');
  if (mask !== DEVICE_SECTIONS) {
    if (session.original.length !== BLOCK_SIZE || !Number.isInteger(mask) || mask < 1 || mask > 254 || confirmGame ||
      (session.capability?.generation && descriptorSize(session.capability.generation) !== BLOCK_SIZE))
      throw new Error('Invalid XT2 partial-write mask.');
    if (firmwareMask(session.original, wanted) & ~mask)
      throw new Error('The selected section mask excludes some of the requested changes.');
  }
  return exclusive(session, async () => {
    progress('Checking the controller and current settings…');
    const checked = await preflight(session);
    const { stick, token, unit, assertCurrent } = checked;
    const select = hasProfileSelector(session.original);
    if (select) {
      progress('Checking the primary profile…');
      await verifyPrimary(session, checked);
    }
    progress('Saving a recovery copy…');
    if (confirmGame && session.source === 'device') await saveBackup(session, session.original, 'Before game switch');
    else await backUp(session, 'Before write');
    if (confirmGame) {
      progress('Confirming the game is still matched…');
      if (!await confirmGame()) throw new Error('The game changed during the check. No settings were written.');
    }
    assertCurrent();
    session.checked = { at: new Date(), how: 'write', ok: false };
    if (select) {
      // Saving the backup and checking the game can both take time. Match
      // the vendor write order, selecting the target again before any mask.
      session.slotPending = true;
      await selectProfile(stick.transport, token, 0, 'write');
      assertCurrent();
      // Leave slotPending set until the same unit's primary is read after restart.
    }
    if (mask !== DEVICE_SECTIONS) {
      progress('Confirming the section mask…');
      session.maskPending = true;
      await requestSections(stick.transport, token, mask);
    }
    progress('Writing settings…');
    assertCurrent();
    if (session.source === 'device') noteUnchecked({ wanted, at: Date.now() }, unit);
    const status = await stick.writeBlock(token, wanted);
    if (status !== STATUS_OK) {
      const label = WRITE_STATUS[status] ?? 'status 0x' + status.toString(16);
      throw new Error(`Write unconfirmed (${label}). Check the controller before trying again.`);
    }
    const stored = await afterRestart(session, unit, progress, repick, true);
    session.checked = { at: new Date(), how: 'write', ok: sameConfig(stored, wanted) };
    if (!session.checked.ok)
      throw new Error('The controller that was picked does not hold the new configuration. Check it again or restore your backup.');
    if (session.source === 'device') noteUnchecked(null, unit);
    return stored;
  });
}

interface FirmwareRestart {
  version: number;
  chooseSize?: (controller: WebHidTransport) => Promise<number>;
}

export async function afterRestart(session: Session, unit: string, progress: Progress, repick?: Repick,
  written = false, upgrade?: FirmwareRestart): Promise<Uint8Array> {
  const old = session.transport!;
  progress('Waiting for the controller to restart…');
  const read = async (candidate: Transport) => {
    try {
      const size = upgrade?.chooseSize && candidate instanceof WebHidTransport
        ? await upgrade.chooseSize(candidate) : session.original.length;
      const { block } = await readDevice(candidate, unit, { size, restorePrimary: session.slotPending });
      if (upgrade && firmwareWord(block) !== upgrade.version)
        throw new Error('Firmware version after restart does not match the selected image. Reconnect and inspect the device.');
      session.slotPending = false;
      session.maskPending = false;
      session.transport = candidate;
      session.capability = undefined;
      session.labels = candidate instanceof MockStick && candidate.model === 'rudder' ? candidate.labels : undefined;
      session.layout = session.layout?.gladiator ? { gladiator: session.layout.gladiator } : undefined;
      if (candidate instanceof WebHidTransport) {
        session.name = candidate.name;
        session.productId = candidate.productId;
      }
      return block;
    } catch (e) {
      if (candidate !== old) await candidate.close();
      throw e;
    }
  };
  if (old instanceof WebHidTransport) {
    await sleep(1500);
    await old.close();
    for (let i = 0; i < 20; i++) {
      const found = (await grantedSticks()).filter(d => d.productId === session.productId && !d.opened);
      if (found.length > 1) break;
      if (found.length === 1) {
        let candidate: WebHidTransport;
        try { candidate = await openGranted(found[0]); } catch { break; }
        try { return await read(candidate); }
        catch (err) {
          // Do not dismiss a post-install version failure or a declined format
          // check by automatically asking the user to pick a second time.
          if (upgrade) throw err;
          break;
        }
      }
      await sleep(300);
    }
  } else {
    const start = Date.now();
    let gone = false;
    for (;;) {
      if (Date.now() - start > 15000) throw new Error('The controller did not come back.');
      await sleep(100);
      try {
        await old.receive();
        if (gone || Date.now() - start > 1000) break;
      } catch { gone = true; }
    }
    if (!session.forgets) return read(old);
  }
  if (!repick) throw new Error((written ? 'The configuration was written. ' : '') + 'Reconnect the controller to verify the result.');
  progress((written ? 'Written. ' : '') + 'Select the same controller again to check the result.');
  return read(await repick());
}

export async function pickAgain(session: Session): Promise<Transport | null> {
  return session.source === 'demo' ? session.transport ?? null : requestStick(session.transport);
}

export async function checkStick(session: Session, candidate?: Transport): Promise<{ stored: Uint8Array; drift: DiffRun[] }> {
  return exclusive(session, async () => {
    const t = candidate ?? session.transport!;
    try {
      const { block: stored } = await readDevice(t, session.unit, { size: session.original.length, restorePrimary: session.slotPending });
      if (t !== session.transport) {
        await session.transport!.close();
        session.transport = t;
        session.capability = undefined;
        session.labels = t instanceof MockStick && t.model === 'rudder' ? t.labels : undefined;
        session.layout = session.layout?.gladiator ? { gladiator: session.layout.gladiator } : undefined;
        if (t instanceof WebHidTransport) {
          session.name = t.name;
          session.productId = t.productId;
        }
      }
      const drift = diffBlocks(session.original, stored);
      session.checked = { at: new Date(), how: 'check', ok: sameConfig(session.original, stored) };
      if (session.checked.ok) session.slotPending = false;
      return { stored, drift };
    } catch (e) {
      if (t !== session.transport) await t.close();
      throw e;
    }
  });
}

const UNCHECKED = 'vkb-unleashed:unchecked-write:';
const DAY = 24 * 3600 * 1000;
const store = () => typeof window !== 'undefined' && window.localStorage ? window.localStorage : typeof sessionStorage === 'undefined' ? null : sessionStorage;

export function noteUnchecked(w: { wanted: Uint8Array; at: number } | null, unit = ''): void {
  try {
    if (w) store()?.setItem(UNCHECKED + unit, JSON.stringify({ at: w.at, wanted: hex(w.wanted, '') }));
    else store()?.removeItem(UNCHECKED + unit);
  } catch { /* The durable backup is separate. */ }
}

function pendingWrite(size: number, unit: string): { at: number; wanted: string } | undefined {
  try {
    const raw = store()?.getItem(UNCHECKED + unit);
    if (!raw) return;
    const { at, wanted } = JSON.parse(raw);
    if (!Number.isSafeInteger(at) || Math.abs(Date.now() - at) > DAY ||
        typeof wanted !== 'string' || wanted.length !== size * 2 || !/^[a-f0-9]+$/i.test(wanted)) {
      noteUnchecked(null, unit);
      return;
    }
    return { at, wanted };
  } catch { return undefined; }
}

export function settleUnchecked(block: Uint8Array, unit = ''): Session['late'] {
  const pending = pendingWrite(block.length, unit);
  if (!pending) return;
  const ok = sameConfig(block, fromHex(pending.wanted));
  if (ok) noteUnchecked(null, unit);
  return { ok, writtenAt: new Date(pending.at) };
}

export const forgetUnchecked = (unit?: string) => noteUnchecked(null, unit);

export function download(name: string, data: Uint8Array, mime = 'application/octet-stream'): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const slug = (name: string) => name.replace(/vkb-?sim/gi, '').replace(/\(.*?\)/g, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'controller';
export const backupName = (session: Session) => `vkb-${slug(session.name)}-backup-${new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)}.cfg`;
export const profileName = (session: Session) => `vkb-${slug(session.name)}-profile.cfg`;
export const asCfg = cfgEncrypt;
