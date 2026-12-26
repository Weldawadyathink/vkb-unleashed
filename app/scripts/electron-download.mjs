import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const checksums = require('electron/checksums.json');

/** Use the checksums shipped with the pinned Electron npm package just like
 * its installer. The packager otherwise fetches a remote checksum list
 * even when npm ci has already verified and cached the runtime. */
export function runtimeDownload(version, platform, arch, cacheRoot) {
  const name = 'electron-v' + version + '-' + platform + '-' + arch + '.zip';
  const digest = checksums[name];
  if (!/^[0-9a-f]{64}$/.test(digest)) throw new Error('Missing locked Electron checksum for ' + name);
  return { checksums: { [name]: digest }, ...(cacheRoot && { cacheRoot }) };
}

const transient = new Set(['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_SOCKET']);
export async function withNetworkRetry(build, wait = delay) {
  for (let attempt = 0; ; attempt++) {
    try { return await build(); }
    catch (e) {
      const code = e?.cause?.code ?? e?.code;
      if (attempt >= 2 || !transient.has(code)) throw e;
      const ms = 2000 * 2 ** attempt;
      console.warn('Electron download interrupted (' + code + '). Retrying in ' + ms / 1000 + ' seconds.');
      await wait(ms);
    }
  }
}
