import { CollectionSession, type CollectionRequest } from './core/collection';

const session = new CollectionSession();
globalThis.onmessage = async ({ data }: MessageEvent<CollectionRequest>) => {
  try {
    const result = await session.handle(data);
    if ('file' in result) globalThis.postMessage(result, { transfer: [result.file.buffer as ArrayBuffer] });
    else globalThis.postMessage(result);
  } catch (err) {
    globalThis.postMessage({ error: err instanceof Error ? err.message : 'Could not complete the library backup.' });
  }
};
