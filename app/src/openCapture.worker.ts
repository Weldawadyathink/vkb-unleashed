import { openCapture } from './core/replay';

// Validate captures away from the renderer, including full 20,000-report
// Input monitor logs. Transfer ownership of raw bytes instead of copying them.
globalThis.onmessage = async (event: MessageEvent<File[]>) => {
  try {
    const opened = await openCapture(event.data);
    const transfer: Transferable[] = [];
    for (const row of opened.capture.frames) if ('bytes' in row) transfer.push(row.bytes.buffer as ArrayBuffer);
    globalThis.postMessage(opened, { transfer });
  } catch (e) {
    globalThis.postMessage({ error: e instanceof Error ? e.message : 'Invalid input file.' });
  }
};
