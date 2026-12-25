import { importLibrary } from './core/library';
import { createLibraryZip, readLibraryZip, type LibraryItem } from './core/libraryTransfer';

type Job = { mode: 'read'; file: File } | { mode: 'write' | 'import'; items: LibraryItem[] };

globalThis.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    if (data.mode === 'read') {
      globalThis.postMessage({ bundle: await readLibraryZip(data.file) });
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
