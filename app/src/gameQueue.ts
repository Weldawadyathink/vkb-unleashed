// One controller at a time. A restart may need the shared USB picker, and serial
// execution lets a pending match expire before any write to the next device.
let gameQueue = Promise.resolve();

export function queueGameAction(work: () => Promise<void>, fail: (error: unknown) => void) {
  gameQueue = gameQueue.then(work).catch(fail);
}
