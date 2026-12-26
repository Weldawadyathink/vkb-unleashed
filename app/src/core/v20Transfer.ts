import { firmwareWord, isPairFile, NG_HEADER, NG_PAIR, profileBaseName } from './block';
import { crc32Stm32 } from './bytes';
import { createArchive, mergeCopies, readArchive, safe, stamp, type ArchiveFormat } from './libraryArchive';
import { type NgEntry, openNg } from './v20Library';

export type NgPortable = Omit<NgEntry, 'id' | 'mark'> & { extension: 'bin' | 'cfg' };
type Fields = Omit<NgPortable, 'file'>;
export type NgBundle = { created: number; items: NgPortable[] };

function fields(item: Fields): Fields {
  if (!item || !safe(item.name, 120) || !item.name.trim() || !stamp(item.created) ||
      item.extension !== 'bin' && item.extension !== 'cfg' ||
      !Number.isInteger(item.checksum) || item.checksum < 0 || item.checksum > 0xffffffff ||
      item.demo !== undefined && typeof item.demo !== 'boolean' ||
      item.slot === undefined && item.version !== undefined ||
      item.slot !== undefined && (item.demo || item.extension !== 'bin' || !Number.isInteger(item.slot) ||
        item.slot < 0 || item.slot > 7 || !Number.isInteger(item.version))) throw new Error('Invalid V20 library details.');
  const { name, created, extension, checksum, demo, slot, version } = item;
  return { name, created, extension, checksum, ...(demo && { demo }), ...(slot !== undefined && { slot, version }) };
}

export function portableNg({ name, created, slot, version, demo, file, checksum }: Omit<NgEntry, 'id' | 'mark'>): NgPortable {
  return { name, created, slot, version, demo, file, checksum, extension: file.length === NG_PAIR ? 'bin' : 'cfg' };
}

function validate(item: NgPortable) {
  if (!(item.file instanceof Uint8Array) || item.file.length !== (item.extension === 'bin' ? NG_PAIR : NG_PAIR + NG_HEADER))
    throw new Error('Invalid V20 copy size.');
  const { data } = openNg(item);
  if (item.slot !== undefined && firmwareWord(data) !== item.version) throw new Error('V20 backup firmware mismatch.');
}

export const ngLibraryFormat: ArchiveFormat<Fields> = {
  format: 'vkb-unleashed/v20-library/1', fields, validate,
  path: (row, n) => 'v20/' + String(n + 1).padStart(4, '0') + '.' + row.extension,
  accepts: (name, bytes) => /^v20\/\d{4}\.bin$/.test(name) ? bytes === NG_PAIR :
    /^v20\/\d{4}\.cfg$/.test(name) && bytes === NG_HEADER + NG_PAIR,
  invalid: 'Choose an unmodified V20 library ZIP. For a controller archive use Open V20 backup ZIP.',
};
export const createNgLibraryZip = (items: NgPortable[]) => createArchive(ngLibraryFormat, items);
export const readNgLibraryZip = (file: Blob): Promise<NgBundle> => readArchive(ngLibraryFormat, file);

export function checkedNgCopy(item: NgPortable): NgPortable {
  // Rebuild the fields even for a request from the UI. Neither IDs nor
  // device-specific marks may be supplied by a file or a transfer worker.
  const copy = { ...fields(item), file: item.file.slice() };
  validate(copy);
  return copy;
}

export function mergeNgCopies(existing: NgEntry[], incoming: NgPortable[]) {
  return mergeCopies(existing.map(portableNg), incoming, () => 'v20',
    item => [item.slot, item.version, !!item.demo]);
}

export type NgFileReview = import('./transferWorker').FileCheck<NgPortable>;
export async function reviewNgFiles(files: File[]): Promise<NgFileReview> {
  if (!files.length || files.length > 4096) throw new Error('Choose 1 to 4,096 individual V20 files.');
  const items: NgPortable[] = [], rejected: NgFileReview['rejected'] = [];
  for (let start = 0; start < files.length; start += 16) {
    const batch = files.slice(start, start + 16);
    const results = await Promise.allSettled(batch.map(async input => {
      if (!isPairFile(input)) throw new Error('Expected a 6,144-byte V20 .bin or a 6,208-byte .cfg or .bak.');
      const name = profileBaseName(input.name, true).trim().slice(0, 120).replace(/[\ud800-\udbff]$/, '');
      if (/[\\/]/.test(name)) throw new Error('Invalid file name.');
      const file = new Uint8Array(await input.arrayBuffer());
      if (input.size !== file.length) throw new Error('Incomplete read.');
      return checkedNgCopy(portableNg({ name, created: stamp(input.lastModified) ? input.lastModified : Date.now(),
        file, checksum: crc32Stm32(file) }));
    }));
    results.forEach((result, i) => {
      if (result.status === 'fulfilled') items.push(result.value);
      else rejected.push({ name: safe(batch[i].name, 255) ? batch[i].name : 'Unnamed file',
        reason: result.reason instanceof Error && result.reason.name === 'Error' ? result.reason.message : 'Unable to read file.' });
    });
  }
  return { items, rejected, ignored: 0 };
}
