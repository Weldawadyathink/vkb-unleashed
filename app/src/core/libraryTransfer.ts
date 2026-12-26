import { cfgDecrypt, isProfileSize } from './block';
import type { MacroFile, Profile } from './library';
import { BANK_SIZE, validateBank } from './macros';
import { createArchive, mergeCopies, readArchive, safe, stamp, type ArchiveFormat } from './libraryArchive';

/** Portable data has no unit ID, verification flags, game rules or storage keys. */
export type LibraryItem = {
  type: 'profile' | 'macro'; legacy?: boolean; backup: boolean; name: string; description: string;
  device: string; productId?: number; created: number; updated: number; file: Uint8Array;
};
export type LibraryBundle = { created: number; items: LibraryItem[] };

export function portableItems(profiles: Profile[], banks: MacroFile[]): LibraryItem[] {
  return [
    ...profiles.map(({ kind, name, description, device, productId, created, updated, file }) =>
      ({ type: 'profile' as const, name, description, device, productId, created, updated, file, backup: kind === 'backup' })),
    ...banks.map(({ name, device, updated, backup, file, legacy }) =>
      ({ type: 'macro' as const, name, description: '', device, ...(legacy !== undefined && { legacy }), created: updated, updated, file, backup })),
  ];
}

function metadata(item: Omit<LibraryItem, 'file'>) {
  if (!item || !['profile', 'macro'].includes(item.type) || typeof item.backup !== 'boolean' ||
      item.legacy !== undefined && (typeof item.legacy !== 'boolean' || item.type !== 'macro') ||
      !safe(item.name, 120) || !item.name.trim() || !safe(item.description, 2000) || !safe(item.device, 512) ||
      item.productId !== undefined && (!Number.isInteger(item.productId) || item.productId < 1 || item.productId > 65535) ||
      !stamp(item.created) || !stamp(item.updated) || item.updated < item.created ||
      item.type === 'macro' && (item.description || item.productId !== undefined))
    throw new Error('Invalid profile or macro details in library.');
  const { type, backup, name, description, device, productId, created, updated } = item;
  return { type, backup, name, description, device, productId, created, updated, ...(item.legacy !== undefined && { legacy: item.legacy }) };
}
export function checkLibraryItem(item: LibraryItem) {
  metadata(item);
  if (!(item.file instanceof Uint8Array)) throw new Error('Missing library item.');
  if (item.type === 'macro') validateBank(item.file, item.legacy);
  else cfgDecrypt(item.file);
}

function pathFor(type: LibraryItem['type'], i: number) {
  const n = (i + 1).toString().padStart(4, '0');
  return type === 'profile' ? 'profiles/' + n + '.cfg' : 'macros/' + n + '.mcr';
}

export const libraryFormat: ArchiveFormat<Omit<LibraryItem, 'file'>> = {
  format: 'vkb-unleashed/library/1', fields: metadata, validate: checkLibraryItem,
  path: (item, i) => pathFor(item.type, i),
  accepts: (name, size) => /^profiles\/\d{4}\.cfg$/.test(name) ? isProfileSize(size) :
    /^macros\/\d{4}\.mcr$/.test(name) && size === BANK_SIZE,
  invalid: 'Choose an unmodified VKB Unleashed library ZIP. For one controller, use Open recovery ZIP.',
};
export const createLibraryZip = (items: LibraryItem[]) => createArchive(libraryFormat, items);
export const readLibraryZip = (file: Blob): Promise<LibraryBundle> => readArchive(libraryFormat, file);

export function mergePlan(current: LibraryItem[], incoming: LibraryItem[]) {
  return mergeCopies(current, incoming, item => item.type + '/' + +item.backup,
    item => [item.device, item.description, item.productId, !!item.legacy]);
}
