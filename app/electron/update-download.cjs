'use strict';

const { createHash } = require('node:crypto');
const path = require('node:path');
const { createReadStream } = require('node:fs');
const { mkdir, mkdtemp, rename, rmdir, stat, unlink } = require('node:fs/promises');
const { MAX_ARCHIVE, FEED } = require('./updates.cjs');

const releaseUrl = /^https:\/\/github\.com\/Weldawadyathink\/vkb-unleashed\/releases\/download\/v[\d.]+\/VKB-Unleashed-[\d.]+-(?:(?:windows|macos)-(?:arm64|x64)\.zip|linux-(?:arm64|x64)\.(?:tar\.gz|deb))$/;
function allowedRequest(url) {
  if (url === FEED || releaseUrl.test(url)) return true;
  try {
    const dest = new URL(url);
    return dest.protocol === 'https:' && !dest.username && !dest.password && !dest.port &&
      ['release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(dest.hostname);
  } catch { return false; }
}

async function verifyArchive(location, asset, signal) {
  const file = await stat(location);
  if (!file.isFile() || file.size !== asset.size) throw new Error('The download was incomplete.');
  const hash = createHash('sha256');
  let seen = 0;
  for await (const data of createReadStream(location, { signal })) {
    seen += data.length;
    if (seen > asset.size) throw new Error('Unexpected archive size.');
    hash.update(data);
  }
  if (seen !== asset.size || 'sha256:' + hash.digest('hex') !== asset.digest)
    throw new Error('The downloaded archive failed SHA-256 verification.');
}

// Chromium may deliver will-download after cancellation or a timeout. Keep a
// deny-by-default listener on this isolated session, even between requests.
const listeners = new WeakMap();
function receiver(ses) {
  if (!listeners.has(ses)) {
    const slot = {};
    ses.on('will-download', (event, item) => {
      if (!slot.active) event.preventDefault();
      else slot.active(event, item);
    });
    listeners.set(ses, slot);
  }
  return listeners.get(ses);
}

// Use Chromium's download manager and a dedicated, non-persistent session.
// The partial file never has a runnable or extractable extension.
function transfer(ses, asset, partial, progress, signal) {
  return new Promise((resolve, reject) => {
    const slot = receiver(ses);
    if (slot.active) { reject(new Error('Another download is in progress.')); return; }
    let item, settled = false, last = -1;
    const stop = () => finish(new Error('Download cancelled.'));
    const timeout = setTimeout(() => finish(new Error('The download timed out.')), 15 * 60_000);
    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal.removeEventListener('abort', stop);
      slot.active = undefined;
      if (error) {
        try { item?.cancel(); } catch { /* already stopped */ }
        reject(error);
      } else resolve();
    }
    function receive(event, candidate) {
      const chain = candidate.getURLChain();
      if (item || chain[0] !== asset.url || !chain.every(allowedRequest)) {
        event.preventDefault();
        if (!item) finish(new Error('Unexpected download address.'));
        return;
      }
      try {
        item = candidate;
        item.setSavePath(partial);
        const report = () => {
          if (settled) return;
          const bytes = item.getReceivedBytes(), total = item.getTotalBytes();
          if (bytes > asset.size || total > 0 && total !== asset.size) {
            finish(new Error('Unexpected download size.'));
            return;
          }
          const percent = Math.floor(bytes * 100 / asset.size);
          if (percent !== last) { last = percent; progress(percent); }
        };
        item.on('updated', report);
        item.once('done', (_event, state) => {
          item.removeListener('updated', report);
          item = undefined;
          finish(state === 'completed' ? undefined : new Error('The download was interrupted.'));
        });
        report();
      } catch (error) { finish(error); }
    }
    if (signal.aborted) { stop(); return; }
    signal.addEventListener('abort', stop, { once: true });
    slot.active = receive;
    try { ses.downloadURL(asset.url); }
    catch (error) { finish(error); }
  });
}

async function downloadArchive(ses, downloads, asset, progress, signal) {
  if (!releaseUrl.test(asset.url) || asset.url.split('/').pop() !== asset.name ||
      !Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > MAX_ARCHIVE ||
      !/^sha256:[a-f\d]{64}$/.test(asset.digest)) throw new Error('Invalid release archive.');
  signal.throwIfAborted();
  await mkdir(downloads, { recursive: true });
  const dir = await mkdtemp(path.join(downloads, 'VKB-Unleashed-'));
  const partial = path.join(dir, asset.name + '.partial');
  const destination = path.join(dir, asset.name);
  try {
    await transfer(ses, asset, partial, progress, signal);
    progress('verifying');
    await verifyArchive(partial, asset, signal);
    signal.throwIfAborted();
    await rename(partial, destination);
    return destination;
  } catch (e) {
    await unlink(partial).catch(() => {});
    await unlink(partial + '.crdownload').catch(() => {});
    await rmdir(dir).catch(() => {});
    throw e;
  }
}

module.exports = { allowedRequest, downloadArchive, verifyArchive };
