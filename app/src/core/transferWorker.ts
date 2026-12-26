export type TransferJob<T> = { mode: 'read'; file: File } | { mode: 'files'; files: File[]; ignored: number } |
  { mode: 'write' | 'import'; items: T[] };
export type FileCheck<T> = { items: T[]; rejected: { name: string; reason: string }[]; ignored: number };
export type TransferPreview<T> = { items: T[]; created: number } | FileCheck<T>;
export type TransferResult = { added: number; skipped: number; renamed: number };
export type TransferReply<T> = { archive: Uint8Array } | { bundle: TransferPreview<T> } |
  { result: TransferResult } | { error: string };

export function setupTransfer<T>(actions: {
  open: (file: Blob) => Promise<{ items: T[]; created: number }>;
  check: (files: File[], ignored: number) => Promise<FileCheck<T>>;
  create: (items: T[]) => Promise<Uint8Array>;
  save: (items: T[]) => Promise<TransferResult>;
}) {
  globalThis.onmessage = async ({ data }: MessageEvent<TransferJob<T>>) => {
    try {
      if (data.mode === 'read') {
        globalThis.postMessage({ bundle: await actions.open(data.file) });
      } else if (data.mode === 'files') {
        globalThis.postMessage({ bundle: await actions.check(data.files, data.ignored) });
      } else if (data.mode === 'write') {
        const archive = await actions.create(data.items);
        await actions.open(new Blob([archive as BlobPart]));
        globalThis.postMessage({ archive }, { transfer: [archive.buffer as ArrayBuffer] });
      } else if (data.mode === 'import') {
        globalThis.postMessage({ result: await actions.save(data.items) });
      } else throw new Error('Unknown transfer.');
    } catch (err) {
      globalThis.postMessage({ error: err instanceof Error ? err.message : 'Library transfer failed.' });
    }
  };
}
