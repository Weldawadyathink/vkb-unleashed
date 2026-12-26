'use strict';

// Explicit network integration check. Separate from the offline CI suite.
// Downloads a public preview into a disposable directory, never runs it.
const { app, session } = require('electron');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { buildTarget, createUpdates } = require('../electron/updates.cjs');
const { allowedRequest, downloadArchive, verifyArchive } = require('../electron/update-download.cjs');

const dir = mkdtempSync(path.join(tmpdir(), 'unleashed-update-test-'));
// Playwright supplies a separate user data directory and cleans it on exit.

app.whenReady().then(async () => {
  const ses = session.fromPartition('unleashed-updates', { cache: false });
  ses.webRequest.onBeforeRequest((details, callback) => {
    const cancel = details.method !== 'GET' || !allowedRequest(details.url);
    console.log(details.method, new URL(details.url).hostname, cancel ? 'blocked' : 'allowed');
    callback({ cancel });
  });
  const target = process.env.TEST_APPLE_SILICON ? buildTarget('darwin', 'x64', true) :
    process.env.TEST_DEBIAN ? buildTarget('linux', process.arch, false, '/opt/vkb-unleashed/vkb-unleashed') :
      buildTarget(process.platform, process.arch);
  const u = await createUpdates({ dir, target, version: '0.0.1', request: (url, options) => ses.fetch(url, options), notify() {} });
  assert.equal(u.due(), false);
  const state = await u.check();
  assert.equal(state.error, '');
  assert.equal(state.available, true);
  const asset = await u.downloadAsset();
  console.log('Downloading', asset.name, asset.size);
  const file = await downloadArchive(ses, dir, asset, n => {
    if (n === 'verifying' || n % 25 === 0) console.log(n);
  }, AbortSignal.timeout(180000));
  assert.equal(path.basename(file), asset.name);
  await verifyArchive(file, asset);
  console.log('Verified', asset.name, asset.digest);
}).then(() => app.exit(0)).catch(e => { console.error(e); app.exit(1); });
app.once('quit', () => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
