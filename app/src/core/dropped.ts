import { isPairFile } from './block';
import { FILE_LIMIT, selectLibraryFiles } from './libraryFiles';
import type { TransferJob } from './transferWorker';

export type IncomingTransfer = Extract<TransferJob<never>, { mode: 'read' | 'files' }>;
export type LibraryDrop = IncomingTransfer | { mode: 'backup'; file: File };
type Route = { target: 'collection'; file: File } | { target: 'library' | 'v20Library'; input: LibraryDrop } | { target: 'firmware' };

// Unleashed puts a stored JSON index or the first slot at the start of a ZIP.
// This is only a routing hint. The destination rechecks the entire archive.
async function archive(file: File): Promise<Route | undefined> {
  const prefix = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  if (prefix.length < 30) return;
  const header = new DataView(prefix.buffer);
  if (header.getUint32(0, true) !== 0x04034b50 || header.getUint16(8, true)) return;
  const end = 30 + header.getUint16(26, true);
  const offset = end + header.getUint16(28, true);
  const decoder = new TextDecoder();
  const name = decoder.decode(prefix.subarray(30, end));
  if (/^slot-[0-7]\.cfg$/.test(name)) return { target: 'library', input: { mode: 'backup', file } };
  if (name !== 'library.json' && name !== 'manifest.json') return;
  const format = /^\s*\{\s*"format"\s*:\s*"vkb-unleashed\/([^"/]+)\//.exec(decoder.decode(prefix.subarray(offset)))?.[1];
  if (name === 'manifest.json') {
    if (format === 'v20-backup') return { target: 'v20Library', input: { mode: 'backup', file } };
    if (format === 'controller-backup') return { target: 'library', input: { mode: 'backup', file } };
  }
  if (name === 'library.json' && format === 'collection') return { target: 'collection', file };
  if (name === 'library.json') return { target: format === 'v20-library' ? 'v20Library' : 'library', input: { mode: 'read', file } };
}

async function firmwarePackages(files: File[]) {
  if (!files.length || files.length > 192 || files.some(f => !/\.(?:zip|rar|vkb)$/i.test(f.name))) return false;
  if (files.some(f => /\.(rar|vkb)$/i.test(f.name))) return true;
  const { HISTORY } = await import('./firmware-history');
  const names = new Set(['v2_20_c.zip', ...HISTORY.map(([path]) => path.split('/').pop()!.toLowerCase())]);
  if (files.every(f => names.has(f.name.toLowerCase()))) return true;
  if (files.length !== 1) return false;
  const file = files[0];
  const { PACK_SHA256, PACK_SIZE, sha256 } = await import('./firmware');
  const possible = HISTORY.filter(([, size]) => size === file.size);
  if (!possible.length && file.size !== PACK_SIZE) return false;
  const digest = await sha256(new Uint8Array(await file.arrayBuffer()));
  return digest === PACK_SHA256 || possible.some(([, , hash]) => hash === digest);
}

export async function routeDrop(files: File[]): Promise<Route> {
  if (!files.length || files.length > FILE_LIMIT) throw new Error('Choose 1 to 4,096 files at a time.');
  if (files.some(file => /\.dtb$/i.test(file.name))) throw new Error('Open one detent database at a time.');
  if (files.some(file => /\.(csv|vkbtest)$/i.test(file.name))) throw new Error('Open tester recordings separately from profiles.');
  if (await firmwarePackages(files)) return { target: 'firmware' };
  if (files.some(file => /\.(vkb|rar)$/i.test(file.name))) throw new Error('Choose up to 192 firmware files separately from profiles.');
  if (files.length === 1 && /\.zip$/i.test(files[0].name)) {
    const route = await archive(files[0]);
    if (route) return route;
  }
  if (files.every(isPairFile)) return { target: 'v20Library', input: { mode: 'files', files, ignored: 0 } };
  const selection = selectLibraryFiles(files, true);
  if (!selection.files.length) throw new Error('Choose profiles, macro banks or a profile ZIP.');
  return { target: 'library', input: { mode: 'files', ...selection } };
}
