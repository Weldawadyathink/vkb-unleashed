import { createArchive, readArchive, type ControllerBackup } from './core/backup';
import { saveBackup, saveBank } from './core/library';
import { legacyMacroProfile, macroSupport, sameBank } from './core/macros';
import { readMacroBank } from './macroTransfer';
import { download, exclusive, preflight, sameConfig, slug, type Progress, type Session } from './session';
import { collectSlots, knownSlots } from './slots';
export { knownSlots };

type Controller = Awaited<ReturnType<typeof preflight>>;

/** Caller owns the controller lock and has verified this unit. */
export async function captureRecovery(s: Session, controller: Controller, progress: Progress, includeMacros: boolean) {
  if (!s.productId) throw new Error('Reconnect to identify the controller.');
  const profiles = await collectSlots(s, controller, progress);
  let macros: Uint8Array | undefined;
  if (includeMacros && macroSupport(s.original)) {
    progress('Reading the macro bank…');
    const legacy = legacyMacroProfile(s.original);
    macros = await readMacroBank(controller.stick, controller.token, legacy);
    if (legacy && !sameBank(macros, await readMacroBank(controller.stick, controller.token, legacy)))
      throw new Error('The legacy macro bank changed between reads. Check the controller before making a backup.');
  }
  const backup: ControllerBackup = {
    name: s.name, productId: s.productId, created: new Date().toISOString(), simulated: s.source === 'demo',
    inventory: knownSlots(s) !== undefined, profiles, macros,
  };
  controller.assertCurrent();
  return backup;
}

async function collect(s: Session, controller: Controller, progress: Progress, includeMacros: boolean) {
  const backup = await captureRecovery(s, controller, progress, includeMacros);
  const { profiles, macros } = backup;
  progress('Checking the backup archive…');
  const bytes = await createArchive(backup);
  const verified = await readArchive(new Blob([bytes as BlobPart]));
  for (const [n, b] of profiles) {
    const copy = verified.profiles.get(n);
    if (!copy || !sameConfig(copy, b)) throw new Error('Profile backup verification failed for slot ' + n + '.');
  }
  if (macros && (!verified.macros || !sameBank(macros, verified.macros))) throw new Error('Macro backup verification failed.');
  return { bytes, backup };
}

function exportFile({ bytes, backup }: Awaited<ReturnType<typeof collect>>) {
  const date = backup.created.slice(0, 19).replace(/[:T]/g, '-');
  download('vkb-' + slug(backup.name) + '-recovery-' + date + '.zip', bytes, 'application/zip');
}

export function exportRecovery(s: Session, progress: Progress, includeMacros: boolean) {
  return exclusive(s, async () => {
    const saved = await collect(s, await preflight(s), progress, includeMacros);
    exportFile(saved);
    return saved.backup;
  });
}

/** Back up every known profile and the separate macro bank before a destructive command. */
export async function prepareRecovery(s: Session, controller: Controller, reason: string, progress: Progress) {
  const saved = await collect(s, controller, progress, true);
  const { profiles, macros } = saved.backup;
  if (s.source === 'device') {
    progress('Saving and verifying recovery copies in the library…');
    for (const [slot, block] of profiles)
      await saveBackup(s, block, reason + ' · slot ' + slot);
    if (macros) await saveBank(s, macros, reason + ' · ' + new Date().toLocaleString(), true, legacyMacroProfile(s.original));
    exportFile(saved);
  }
  return saved.backup;
}
