import { reviewLibraryFiles } from './core/libraryFiles';
import { importLibrary } from './core/library';
import { createLibraryZip, readLibraryZip, type LibraryItem } from './core/libraryTransfer';

export type TransferJob = { mode: 'read'; file: File } | { mode: 'files'; files: File[]; ignored: number } |
  { mode: 'write' | 'import'; items: LibraryItem[] };

globalThis.onmessage = async ({ data }: MessageEvent<TransferJob>) => {
  try {
    if (data.mode === 'read') {
      globalThis.postMessage({ bundle: await readLibraryZip(data.file) });
    } else if (data.mode === 'files') {
      globalThis.postMessage({ bundle: await reviewLibraryFiles(data.files, data.ignored) });
    } else if (data.mode === 'write') {
      const archive = await createLibraryZip(data.items);
      await readLibraryZip(new Blob([archive as BlobPart]));
      globalThis.postMessage({ archive }, { transfer: [archive.buffer as ArrayBuffer] });
    } else {
      globalThis.postMessage({ result: await importLibrary(data.items) });
    }
  } catch (err) {
    globalThis.postMessage({ error: err instanceof Error ? err.message : 'Library transfer failed.' });
  }
};
