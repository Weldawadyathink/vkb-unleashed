import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { runtimeDownload, withNetworkRetry } from '../scripts/electron-download.mjs';

const require = createRequire(import.meta.url);
test('packaging uses a pinned runtime checksum for every supported CPU and OS', () => {
  const version = require('../package.json').devDependencies.electron;
  assert.equal(require('electron/package.json').version, version);
  const known = require('electron/checksums.json');
  for (const platform of ['linux', 'darwin', 'win32']) for (const arch of ['arm64', 'x64']) {
    const name = 'electron-v' + version + '-' + platform + '-' + arch + '.zip';
    assert.match(known[name], /^[a-f\d]{64}$/);
    assert.deepEqual(runtimeDownload(version, platform, arch), { checksums: { [name]: known[name] } });
    assert.deepEqual(runtimeDownload(version, platform, arch, 'ci-cache'), {
      checksums: { [name]: known[name] }, cacheRoot: 'ci-cache',
    });
  }
  assert.throws(() => runtimeDownload('0.0.0', 'linux', 'x64'), /Missing locked/);
});

test('only transient network failures retry, with bounded backoff', async () => {
  const log = [];
  const wait = ms => { log.push(ms); };
  const failure = new TypeError('fetch failed', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
  let tries = 0;
  const value = await withNetworkRetry(async () => {
    if (++tries < 3) throw failure;
    return 'built';
  }, wait);
  assert.equal(value, 'built');
  assert.deepEqual(log, [2000, 4000]);
  tries = 0;
  await assert.rejects(withNetworkRetry(async () => { tries++; throw failure; }, wait), /fetch failed/);
  assert.equal(tries, 3);
  await assert.rejects(withNetworkRetry(async () => { tries++; throw new Error('checksum mismatch'); }, wait), /checksum/);
  assert.equal(tries, 4);
});
