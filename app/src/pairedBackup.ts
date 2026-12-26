import { activeRestriction } from './core/activeSlot';
import type { ControllerBackup } from './core/backup';
import { cfgEncrypt, hasProfileSelector } from './core/block';
import { pairedGrip, type Hand } from './core/gladiatorPair';
import { createLibraryZip, readLibraryZip, type LibraryItem } from './core/libraryTransfer';
import { legacyMacroProfile, macroSupport } from './core/macros';
import { WebHidTransport } from './core/webhid';
import { captureRecovery, knownSlots } from './recovery';
import { exclusive, pendingOperation, preflight, type Progress, type Session } from './session';

export interface PairBackupOptions {
  macros: boolean;
  allowUnknownSlots: boolean;
}
const hands = ['left', 'right'] as const;
const title = { left: 'Left', right: 'Right' };
type Pair = Record<Hand, Session>;

export function missingInventory(s: Session) {
  return hasProfileSelector(s.original) && knownSlots(s) === undefined;
}

export function pairBackupRefusal(pair: Pair) {
  const { left, right } = pair;
  if (left.source !== right.source || left.source === 'file') return 'Connect two controllers or open the dual demo.';
  if (left.transport === right.transport || left.unit === right.unit) return 'Choose two different controllers.';
  for (const side of hands) {
    const s = pair[side];
    const why = !s.transport || !s.unit || !s.productId || s.transport instanceof WebHidTransport && !s.transport.connected ? 'Reconnect the controller.' :
      pendingOperation(s) || activeRestriction(s.transport) ||
      (!s.checked?.ok ? 'Use Check device in its workspace before making a backup.' :
        pairedGrip(s.original, s.productId)?.hand !== side ? 'The grip could not be confirmed.' : '');
    if (why) return title[side] + ' · ' + why;
  }
  return '';
}

function copies(side: Hand, backup: ControllerBackup): LibraryItem[] {
  const name = (backup.simulated ? 'Demo · ' : '') + title[side] + ' Gladiator';
  const time = Date.parse(backup.created);
  const base = { device: name, created: time, updated: time, backup: true };
  const items: LibraryItem[] = [];
  for (const [slot, block] of backup.profiles) {
    items.push({ ...base, type: 'profile', name: name + ' · Slot ' + slot,
      description: slot ? 'Onboard profile' : backup.inventory ? 'Primary profile' : 'Primary profile · No slot inventory',
      productId: backup.productId, file: cfgEncrypt(block) });
  }
  if (backup.macros) items.push({ ...base, type: 'macro', name: name + ' · Macros', description: '',
    legacy: legacyMacroProfile(backup.profiles.get(0)!), file: backup.macros.slice() });
  return items;
}

/** Both workspaces stay locked until the last byte of the joint archive is checked.
 * A failure on either side produces no partial download and never sends a profile write. */
export async function pairedBackup(pair: Pair, { macros, allowUnknownSlots }: PairBackupOptions, progress: Progress) {
  const why = pairBackupRefusal(pair);
  if (why) throw new Error(why);
  if (!allowUnknownSlots && hands.some(side => missingInventory(pair[side])))
    throw new Error('Read both inventories or accept primary-only coverage for the missing list.');
  const { left, right } = pair;
  const inventory = hands.map(side => pair[side].capability);
  return exclusive(left, async () => {
    let current: Hand | undefined;
    try {
      current = 'left';
      progress('Checking the left controller…');
      const first = await preflight(left);
      current = 'right';
      progress('Checking the right controller…');
      const second = await preflight(right);
      const assertPair = () => {
        if (hands.some(side => {
          const t = pair[side].transport;
          return t instanceof WebHidTransport && !t.connected;
        })) throw new Error('A controller disconnected during the backup. Reconnect both and try again.');
        first.assertCurrent();
        second.assertCurrent();
        if (left.capability !== inventory[0] || right.capability !== inventory[1])
          throw new Error('Controller details changed. Check the slot lists and try again.');
      };
      current = undefined;
      assertPair();
      const items: LibraryItem[] = [];
      for (const side of hands) {
        current = side;
        const s = pair[side];
        progress(title[side] + ' · Reading stored settings…');
        const backup = await captureRecovery(s, side === 'left' ? first : second,
          message => progress(title[side] + ' · ' + message), macros && macroSupport(s.original));
        items.push(...copies(side, backup));
        current = undefined;
        assertPair();
      }
      progress('Checking the combined ZIP…');
      const file = await createLibraryZip(items);
      const checked = await readLibraryZip(new Blob([file as BlobPart]));
      if (checked.items.length !== items.length || items.some((item, i) => {
        const other = checked.items[i];
        return other.name !== item.name || other.type !== item.type || other.file.length !== item.file.length ||
          item.file.some((byte, index) => byte !== other.file[index]);
      })) throw new Error('The backup could not be verified.');
      assertPair();
      return { file, names: items.map(item => item.name), demo: left.source === 'demo' };
    } catch (e) {
      if (!current) throw e;
      throw new Error(title[current] + ' · ' + (e instanceof Error ? e.message : 'Cannot read this controller.'));
    }
  }, right);
}
