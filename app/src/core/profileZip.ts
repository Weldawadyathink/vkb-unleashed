import { unzipSync } from 'fflate';
import { isProfileSize, NG_HEADER, NG_PAIR } from './block';

const MAX_ZIP_BYTES = 24 * 1024 * 1024;
const MAX_ENTRIES = 8192;
export const isZip = (name: string) => /\.zip$/i.test(name);
export const isLibraryFile = (name: string) => /\.(cfg|bak|bin|mcr)$/i.test(name);

const damaged = () => new Error('Damaged or unsupported profile ZIP. Try an original ZIP or select the extracted files.');
const tooMany = () => new Error('Select fewer ZIPs. The limit is 24 MiB and 8,192 archive entries per selection.');

// Ordinary ZIP CRC-32, distinct from the checksum inside a controller profile.
// Macro banks have a format marker but no internal checksum.
function crc32(data: Uint8Array) {
  let word = -1;
  for (const b of data) {
    word ^= b;
    for (let i = 0; i < 8; i++) word = (word >>> 1) ^ ((word & 1) ? 0xedb88320 : 0);
  }
  return (word ^ -1) >>> 0;
}

// fflate handles filenames and inflation but does not check ZIP CRCs. Read
// these in the same directory order as its filter. Single disk, no ZIP64.
// https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT §§4.3.12, 4.3.16
function directory(data: Uint8Array, budget: { entries: number }) {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  const u16 = (i: number) => view.getUint16(i, true);
  const u32 = (i: number) => view.getUint32(i, true);
  let end = data.length - 22;
  for (; end >= Math.max(0, data.length - 65557) && u32(end) !== 0x06054b50; end--);
  if (end < Math.max(0, data.length - 65557) || end + 22 + u16(end + 20) !== data.length ||
      u32(end + 4) || u16(end + 8) !== u16(end + 10) || (end >= 20 && u32(end - 20) === 0x07064b50)) throw damaged();
  const count = u16(end + 10);
  if (count > budget.entries) throw tooMany();
  budget.entries -= count;
  let at = u32(end + 16);
  if (at + u32(end + 12) !== end) throw damaged();
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > end || u32(at) !== 0x02014b50 || u16(at + 34) || u16(at + 8) & 1 ||
        u32(at + 42) >= at || u32(at + 20) === 0xffffffff || u32(at + 24) === 0xffffffff) throw damaged();
    entries.push(u32(at + 16));
    at += 46 + u16(at + 28) + u16(at + 30) + u16(at + 32);
  }
  if (at !== end) throw damaged();
  return entries;
}

function unpack(data: Uint8Array, budget: { entries: number; remaining: number }) {
  const checksums = directory(data, budget);
  let index = 0, ignored = 0;
  const chosen = new Map<string, { time: number; size: number; crc: number }>();
  let failure: Error | undefined;
  const refuse = (message: string): never => { throw failure = new Error(message); };
  try {
    const raw = unzipSync(data, { filter: ({ name, originalSize, size, compression, mtime, attrs }) => {
      const crc = checksums[index++];
      if (crc === undefined) throw damaged();
      if (/^(library\.(json|sha256)|profiles\/\d{4}\.cfg|macros\/\d{4}\.mcr)$/i.test(name))
        refuse('Use Open library ZIP to check the archive and its index.');
      if (/^(manifest\.(json|sha256)|slot-[0-7]\.(bin|cfg))$/i.test(name))
        refuse('Use the controller or V20 recovery archive tool for this ZIP.');
      if (name.endsWith('/')) return false;
      if (!isLibraryFile(name) || /^__MACOSX\/|(^|\/)\._/.test(name)) { ignored++; return false; }
      if (chosen.size >= budget.remaining) refuse('Too many files. Choose a smaller group of archives.');
      const fileType = attrs >>> 28;
      if (chosen.has(name) || name.length > 1024 || /(^\/|\\|:|\0|(^|\/)\.\.?\/)/.test(name) ||
          fileType !== 0 && fileType !== 8 || !size || size > 8192 ||
          (compression !== 8 && (compression !== 0 || size !== originalSize)) ||
          !isProfileSize(originalSize) && originalSize !== NG_PAIR && originalSize !== NG_PAIR + NG_HEADER) throw damaged();
      chosen.set(name, { time: mtime.getTime(), size: originalSize, crc });
      return true;
    } });
    if (index !== checksums.length) throw damaged();
    if (!chosen.size) refuse('No supported profiles or macro banks in this ZIP.');
    const files = Array.from(chosen, ([path, { time, size, crc }]) => {
      const bytes = raw[path];
      if (bytes?.length !== size || crc32(bytes) !== crc) throw damaged();
      return new File([bytes as BlobPart], path.slice(path.lastIndexOf('/') + 1), { lastModified: time });
    });
    return { files, ignored };
  } catch { throw failure ?? damaged(); }
}

/** Expand only ZIPs explicitly selected as files. Never recurse into other
 * archives, write extracted paths to disk, or inflate a non-profile member. */
export async function expandProfileZips(input: File[], limit: number) {
  const archives = input.filter(file => isZip(file.name));
  if (archives.length > 128 || archives.reduce((size, file) => size + file.size, 0) > MAX_ZIP_BYTES) throw tooMany();
  const budget = { entries: MAX_ENTRIES, remaining: limit - (input.length - archives.length) };
  const files: File[] = [], rejected: { name: string; reason: string }[] = [];
  let ignored = 0;
  for (const archive of input) {
    if (!isZip(archive.name)) { files.push(archive); continue; }
    try {
      const bytes = new Uint8Array(await archive.arrayBuffer().catch(() => { throw damaged(); }));
      const expanded = unpack(bytes, budget);
      files.push(...expanded.files);
      budget.remaining -= expanded.files.length;
      ignored += expanded.ignored;
    } catch (e) {
      rejected.push({ name: archive.name, reason: e instanceof Error ? e.message : damaged().message });
    }
  }
  return { files, rejected, ignored };
}
