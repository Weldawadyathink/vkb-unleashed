import { firmwareWord } from './core/block';
import type { requestBootloader } from './core/bootHid';
import { Bootloader } from './core/bootloader';
import { sendShort } from './core/commands';
import { firmwareData, modelCandidates, PACK_VERSION, type FirmwareImage } from './core/firmware';
import { saveBank } from './core/library';
import { macroSupport } from './core/macros';
import { MockStick } from './core/mock';
import { sleep } from './core/protocol';
import { VirtualLoader } from './core/virtualLoader';
import { WebHidTransport } from './core/webhid';
import { readMacroBank } from './macroTransfer';
import { afterRestart, backUp, exclusive, preflight, readDevice, usbLock, type Progress, type Repick, type Session } from './session';

export type BootPort = NonNullable<Awaited<ReturnType<typeof requestBootloader>>>;
export type AskLoader = () => Promise<BootPort | undefined>;
export type Decide = (controller: string, image?: FirmwareImage) => Promise<boolean>;
export const RECOVERY_HINT = 'If the controller stays in bootloader mode, close the workspace and open Firmware recovery.';

export function updateRefusal(session: Session, image?: FirmwareImage) {
  if (session.source === 'file') return 'Connect a controller to update its firmware.';
  if (session.source === 'demo') return session.transport instanceof MockStick ? '' : 'No simulator attached.';
  if (!(session.transport instanceof WebHidTransport) || !session.transport.connected || !session.unit)
    return 'Reconnect the original controller before updating.';
  if (firmwareWord(session.original) > PACK_VERSION) return 'This controller already has newer firmware. Downgrades are unavailable.';
  if (!image) return 'Open firmware for your controller.';
  const candidates = modelCandidates(session.name, session.productId);
  // Fitting or removing an Omni adapter changes the appropriate firmware within the same base family.
  const evoVariant = candidates.some(m => m.title.startsWith('Gladiator EVO')) && image.model.title.startsWith('Gladiator EVO');
  if (candidates.length && !candidates.includes(image.model) && !evoVariant)
    return 'This firmware does not match the connected controller family.';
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
  ask: AskLoader, decide: Decide) {
  const refusal = updateRefusal(session, image);
  if (refusal) throw new Error(refusal);
  if (image) firmwareData(image);
  return exclusive(session, async () => {
    progress('Checking controller identity and settings…');
    const { stick, token, unit } = await preflight(session);
    const t = stick.transport;
    const demo = session.source === 'demo';
    progress('Saving and verifying the profile backup…');
    await backUp(session, 'Before firmware update');
    if (macroSupport(session.original)) {
      progress('Checking the macro bank…');
      const bank = await readMacroBank(stick, token);
      if (!demo) await saveBank(session, bank, 'Before firmware update · ' + new Date().toLocaleString(), true);
    }
    try {
      progress('Starting the bootloader…');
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
      const stored = demo ? (await readDevice(t, unit)).block : await afterRestart(session, unit, progress, repick);
      if (install && image && firmwareWord(stored) !== image.version)
        throw new Error('Firmware version after restart does not match the selected image. Reconnect and inspect the device.');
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
