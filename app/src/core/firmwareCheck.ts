import { formatFirmware } from './block';
import { DEVELOPER_MODELS, MODELS, PACK_SHA256, PACK_SIZE, PACK_VERSION, sha256 } from './firmware';
import { hardwareNote } from './firmwareGuide';
import { NG_ARCHIVE } from './firmware-ng';
import { HISTORY } from './firmware-history';

export interface Identity {
  source: 'Release archive' | 'Release' | 'Developer' | 'V20 testing' | 'Historical image' | 'Historical package';
  title: string;
  version: string;
  packageName?: string;
  members?: readonly string[];
  family: string;
  file: string;
  digest: string;
  note: string;
  size: number;
}

const standard = [...MODELS, ...DEVELOPER_MODELS].map((m): Identity => ({
  title: m.title, family: m.family, file: m.file, version: formatFirmware(m.version), size: m.size, digest: m.digest,
  source: m.version === PACK_VERSION ? 'Release' : 'Developer', note: hardwareNote(m),
}));
const archive: Identity = {
  title: 'VKB release ZIP', family: 'All release families', source: 'Release archive',
  digest: PACK_SHA256, size: PACK_SIZE, version: formatFirmware(PACK_VERSION), file: 'v2_20_C.zip',
  note: 'Contains 54 release images. Choose the exact hardware variant separately.',
};
// Names and hashes only. This lookup never creates an installable firmware image.
const legacy = NG_ARCHIVE.map(([file, version, size, digest]): Identity => ({
  file, version: formatFirmware(version), size, digest, family: 'NJoy32 V20', source: 'V20 testing',
  title: file.replace(/^_|_v2_\d+_\d NG\.vkb$/g, '').replaceAll('_', ' '),
  note: 'Archived V20 test firmware. Settings may be incompatible across builds. Installation is unsupported.',
}));

const historical = HISTORY.flatMap(([path, size, digest, version, members]): Identity[] => {
  const parts = path.split('/');
  const file = parts.pop()!;
  const family = parts[0] === 'VKB_Cobra' ? 'Cobra' : parts.slice(1).join(' · ');
  const note = 'Historical firmware. This catalog identifies files only. Installation and recovery are unsupported.';
  const images = members.map(([name, length, hash]): Identity => ({
    title: name.replace(/(?:^|_)v?\d{1,2}_\d{2}(?:_[0-9A-F]|[a-f])?_*\.vkb$/i, '').replaceAll('_', ' ').trim() || family,
    source: 'Historical image', version, family, note, file: name, size: length, digest: hash, packageName: file,
  }));
  const kind = file.toLowerCase().endsWith('.rar') ? 'RAR' : 'ZIP';
  return [...images, {
    source: 'Historical package', version, family, file, size, digest, members: images.map(m => m.file),
    title: (images.length === 1 ? images[0].title : family) + ' · ' + kind,
    note: note + ' This package may include old utilities. No files were unpacked.',
  }];
});
export const knownFirmware: readonly Identity[] = [archive, ...standard, ...legacy, ...historical];
const byDigest = new Map(knownFirmware.map(entry => [entry.digest, entry]));

export function firmwareIdentity(digest: string, size: number) {
  const found = byDigest.get(digest.toLowerCase());
  return found?.size === size ? found : undefined;
}

export function searchFirmware(text: string, source: Identity['source'] | 'All' = 'All') {
  const tokens = text.toLowerCase().replaceAll('_', ' ').split(/\s+/).filter(Boolean);
  return knownFirmware.filter(m => {
    if (source !== 'All' && source !== m.source) return false;
    const attrs = [m.title, m.file, m.family, m.source, m.version].join(' ').toLowerCase();
    return tokens.every(token => attrs.includes(token) || (token.length >= 8 && m.digest.includes(token)));
  });
}

export interface FileCheck {
  name: string;
  size: number;
  digest: string;
  match?: Identity;
  error?: string;
  duplicate?: number;
}

export async function checkFirmware(files: readonly File[], signal: AbortSignal) {
  if (!files.length || files.length > 192) throw new Error('Select between 1 and 192 firmware files.');
  if (files.reduce((sum, f) => sum + f.size, 0) > 32 * 1024 * 1024)
    throw new Error('Check up to 32 MB at a time. Choose the original VKB firmware download.');
  const result: FileCheck[] = [];
  const seen = new Map<string, number>();
  for (const file of files) {
    signal.throwIfAborted();
    const info: FileCheck = { name: file.name, size: file.size, digest: '' };
    result.push(info);
    if (!file.size || file.size > 8 * 1024 * 1024) {
      info.error = !file.size ? 'Empty file.' : 'Larger than any known firmware file.';
      continue;
    }
    try {
      // Limit peak memory to the file being checked. Never decompress an unknown ZIP.
      info.digest = await sha256(new Uint8Array(await file.arrayBuffer()));
      info.match = firmwareIdentity(info.digest, file.size);
      info.duplicate = seen.get(info.digest);
      if (!info.duplicate) seen.set(info.digest, result.length);
      if (!info.match) info.error = 'No catalog match. This file could be a different version, incomplete or modified.';
    } catch { info.error = 'Unable to check this file. Try the HTTPS site or desktop app with a local copy.'; }
  }
  signal.throwIfAborted();
  return result;
}
