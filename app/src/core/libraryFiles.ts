import { cfgEncrypt, firmwareText, isPairFile, isProfileSize, loadBlockFile, profileBaseName } from './block';
import { BANK_SIZE, validateBank } from './macros';
import { expandProfileZips, isLibraryFile, isZip } from './profileZip';
import type { LibraryItem } from './libraryTransfer';

export const FILE_LIMIT = 4096;
export const LIBRARY_ACCEPT = '.cfg,.bak,.bin,.mcr,.zip';
export type FileReview = { items: LibraryItem[]; rejected: { name: string; reason: string }[]; ignored: number };

// Keep unrelated files out of the worker. Even for folder selection we never
// use a relative path as the device identity, profile label or exported note.
export function selectLibraryFiles(selection: ArrayLike<File>, includeZips = false) {
  const files: File[] = [];
  for (let i = 0; i < selection.length; i++) {
    const file = selection[i];
    if (!isLibraryFile(file.name) && !(includeZips && isZip(file.name))) continue;
    if (files.length === FILE_LIMIT) throw new Error('Choose up to 4,096 VKB files at a time. Try a smaller selection.');
    files.push(file);
  }
  return { files, ignored: selection.length - files.length };
}

function label(name: string) {
  return name.split(/[\\/]/).pop()!.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
}

async function readOne(source: File, fallbackDate: number): Promise<LibraryItem> {
  const filename = label(source.name);
  const bank = /\.mcr(?:\.bak)?$/i.test(filename);
  const backup = /\.bak$/i.test(filename);
  if (!isLibraryFile(filename)) throw new Error('Unsupported file type.');
  if (!bank && isPairFile(source)) throw new Error('Open this two-record file in the V20 editor.');
  if (bank ? source.size !== BANK_SIZE : !isProfileSize(source.size))
    throw new Error(bank ? 'Expected a 1,024-byte macro bank.' : 'Expected a 1,024, 2,048 or 4,096-byte profile.');
  const base = bank ? filename.replace(/\.mcr(?:\.bak)?$/i, '') : profileBaseName(filename);
  const name = base.slice(0, 120).replace(/[\ud800-\udbff]$/, '').trim() || (bank ? 'Macro bank' : 'Profile');
  const date = source.lastModified;
  const updated = Number.isSafeInteger(date) && date >= 0 && date < 8640000000000000 ? date : fallbackDate;
  const common = { name, backup, created: updated, updated, description: '' };
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await source.arrayBuffer()); }
  catch { throw new Error('Could not read this file. Check access and try again.'); }
  if (bytes.length !== source.size) throw new Error('The file changed while reading. Select it again.');
  if (bank) return { ...common, type: 'macro', device: 'VKB macro file', file: validateBank(bytes) };
  const block = loadBlockFile(bytes);
  return { ...common, type: 'profile', device: 'VKB file · FW ' + firmwareText(block), file: cfgEncrypt(block) };
}

/** Read a bounded group at a time, without saving anything. Keep selection
 * order for stable numbering of conflicting names from different folders. */
export async function reviewLibraryFiles(files: File[], ignored = 0): Promise<FileReview> {
  if (files.length > FILE_LIMIT) throw new Error('Choose up to 4,096 files.');
  const expanded = await expandProfileZips(files, FILE_LIMIT);
  files = expanded.files;
  const result: FileReview = {
    items: [], ignored: ignored + expanded.ignored,
    rejected: expanded.rejected.map(({ name, reason }) => ({ name: label(name).slice(0, 255), reason })),
  };
  const now = Date.now();
  for (let i = 0; i < files.length; i += 16) {
    const batch = files.slice(i, i + 16);
    const checked = await Promise.allSettled(batch.map(file => readOne(file, now)));
    checked.forEach((entry, index) => {
      if (entry.status === 'fulfilled') result.items.push(entry.value);
      else result.rejected.push({ name: label(batch[index].name).slice(0, 255) || 'Unnamed file',
        reason: entry.reason instanceof Error ? entry.reason.message : 'Could not open this file.' });
    });
  }
  return result;
}
