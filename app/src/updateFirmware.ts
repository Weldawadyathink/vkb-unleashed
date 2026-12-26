import { BLOCK_SIZE, descriptorSize, firmwareWord, isProfileSize } from './core/block';
import type { requestBootloader } from './core/bootHid';
import { Bootloader } from './core/bootloader';
import { sendShort } from './core/commands';
import { firmwareData, type FirmwareImage } from './core/firmware';
import { firmwareMatch, guidedModels, type HardwareAnswers } from './core/firmwareGuide';
import { MockStick } from './core/mock';
import type { Capability } from './core/metadata';
import { sleep } from './core/protocol';
import { VirtualLoader } from './core/virtualLoader';
import { WebHidTransport } from './core/webhid';
import { prepareRecovery } from './recovery';
import { afterRestart, exclusive, pendingOperation, preflight, readDevice, usbLock, type Progress, type Repick, type Session } from './session';

export type BootPort = NonNullable<Awaited<ReturnType<typeof requestBootloader>>>;
export type AskLoader = () => Promise<BootPort | undefined>;
export type ChooseRestartFormat = (controller: WebHidTransport, version: number) => Promise<number>;
export type Decide = (controller: string, image?: FirmwareImage) => Promise<boolean>;
export const RECOVERY_HINT = 'If the controller stays in bootloader mode, close the workspace and open Firmware recovery.';

export function restartSize(info: Capability, version?: number) {
  const size = descriptorSize(info.generation);
  if (!size || !isProfileSize(size))
    throw new Error('No recognized Classic, XT or XT2 format after restart. Check the hardware and firmware.');
  if (version && info.version && version !== info.version)
    throw new Error('The USB firmware version after restart does not match the selected image.');
  return size;
}

export function connectedFirmware(session: Session, version?: number) {
  return firmwareMatch(session.name, session.original.length === BLOCK_SIZE ? session.productId : undefined,
    version, session.capability?.platform);
}

export function updateRefusal(session: Session, image?: FirmwareImage, guide?: HardwareAnswers) {
  if (session.source === 'file') return 'Connect a controller to update its firmware.';
  if (session.source === 'demo') return session.transport instanceof MockStick ? '' : 'No simulator attached.';
  if (!(session.transport instanceof WebHidTransport) || !session.transport.connected || !session.unit ||
      session.transport.productId !== session.productId || session.transport.name !== session.name)
    return 'Reconnect the original controller before updating.';
  const issue = pendingOperation(session);
  if (issue) return issue;
  const legacy = session.original.length !== BLOCK_SIZE;
  if (legacy && (!session.capability || descriptorSize(session.capability.generation) !== session.original.length ||
    !session.capability.version || session.capability.version !== firmwareWord(session.original)))
    return 'Read device info first. Classic and XT updates require a matching USB generation and firmware version.';
  if (!image) return 'Open firmware for your controller.';
  if (firmwareWord(session.original) > image.version) return 'This controller already has newer firmware. Downgrades are unavailable.';
  const { candidates, conflict, needsGuide } = connectedFirmware(session, image.version);
  if (conflict) return 'The controller name and USB platform indicate different hardware. Check both before updating.';
  if (legacy && !candidates.length) return 'This legacy controller has no matching firmware family. Check the device name and platform.';
  // Fitting or removing an Omni adapter changes the appropriate firmware within the same base family.
  const evoVariant = candidates.some(m => m.title.startsWith('Gladiator EVO')) && image.model.title.startsWith('Gladiator EVO');
  if (candidates.length && !candidates.includes(image.model) && !evoVariant)
    return 'This firmware does not match the connected controller family.';
  if (needsGuide && (!guide || !guidedModels([image.model], guide.family, guide.variant, guide.mount).length))
    return 'Identify the hardware using the guide and choose a matching firmware image.';
  return '';
}

async function withPower<T>(run: () => Promise<T>) {
  const active = typeof window === 'undefined' ? undefined : window.unleashed?.firmwareActive;
  const lock = typeof navigator !== 'undefined' && !active ? await navigator.wakeLock?.request('screen').catch(() => undefined) : undefined;
  if (active) await active(true);
  try { return await run(); }
  finally {
    await lock?.release().catch(() => {});
    if (active) await active(false);
  }
}

async function finish(loader: Bootloader, unit: string, image: FirmwareImage | undefined, progress: Progress, install: boolean) {
  if (!install) {
    progress('Restarting without installing firmware…');
    await loader.restart(unit);
    return;
  }
  await withPower(() => loader.program(unit, image, progress));
}

function recoveryError(e: unknown) {
  return new Error((e instanceof Error ? e.message : String(e)) + ' ' + RECOVERY_HINT);
}

/** Check and back up the original unit while still in normal mode. Hold a single USB lock throughout. */
export async function updateFirmware(session: Session, image: FirmwareImage | undefined, progress: Progress, repick: Repick,
  ask: AskLoader, decide: Decide, chooseFormat?: ChooseRestartFormat, guide?: HardwareAnswers) {
  const refusal = updateRefusal(session, image, guide);
  if (refusal) throw new Error(refusal);
  if (image) firmwareData(image);
  const legacy = session.source === 'device' && session.original.length !== BLOCK_SIZE;
  if (legacy && !chooseFormat) throw new Error('Updating a legacy controller requires a format check after restart.');
  return exclusive(session, async () => {
    progress('Checking controller identity and settings…');
    const controller = await preflight(session);
    const recheck = updateRefusal(session, image, guide);
    if (recheck) throw new Error(recheck);
    const { stick, token, unit } = controller;
    const t = stick.transport;
    const demo = session.source === 'demo';
    await prepareRecovery(session, controller, 'Before firmware update', progress);
    const afterBackup = updateRefusal(session, image, guide);
    if (afterBackup) throw new Error(afterBackup);
    try {
      progress('Starting the bootloader…');
      controller.assertCurrent();
      session.checked = { how: 'check', ok: false, at: new Date() };
      await sendShort(t, token, 'enterBoot');
      if (t.pace) await sleep(10);
      await sendShort(t, token, 'confirmBoot');
      if (!demo) { await sleep(500); await t.close(); }
      const port = demo ? { loader: new Bootloader(new VirtualLoader(token)), name: 'Simulated VKB bootloader' } : await ask();
      if (!port) throw new Error('No bootloader selected. No firmware records sent.');
      const { loader, name } = port;
      let install = false;
      try {
        progress('Verifying the bootloader and original unit…');
        if (await loader.inspect() !== unit) throw new Error('That bootloader belongs to another controller. No firmware was sent.');
        install = await decide(name, image);
        await finish(loader, unit, image, progress, install);
      } finally { await loader.close(); }
      const upgrade = install && image ? {
        version: image.version,
        chooseSize: legacy && chooseFormat ? (device: WebHidTransport) => chooseFormat(device, image.version) : undefined,
      } : undefined;
      const stored = demo ? (await readDevice(t, unit, { size: session.original.length })).block :
        await afterRestart(session, unit, progress, repick, false, upgrade);
      session.checked = { how: 'check', ok: true, at: new Date() };
      return { stored, install };
    } catch (e) { throw recoveryError(e); }
  });
}

/** A controller already in boot mode cannot provide a normal profile backup.
 * Do not send any record until the user confirms the distinct recovery operation. */
export async function recoverFirmware(port: BootPort, image: FirmwareImage | undefined, progress: Progress, decide: Decide) {
  try {
    return await usbLock(async () => {
      progress('Checking the bootloader and device identity…');
      const unit = await port.loader.inspect();
      if (image) firmwareData(image);
      const proceed = await decide(port.name, image);
      if (!proceed) return;
      await finish(port.loader, unit, image, progress, !!image);
      return { unit, version: image?.version };
    });
  } finally { await port.loader.close(); }
}
