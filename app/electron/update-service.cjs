'use strict';

const { app, ipcMain, session, shell } = require('electron');
const { buildTarget, createUpdates } = require('./updates.cjs');
const { allowedRequest, downloadArchive } = require('./update-download.cjs');

function registerUpdates(trusted, activeWindow, firmwareBusy) {
  const ses = session.fromPartition('unleashed-updates', { cache: false });
  ses.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: details.method !== 'GET' || !allowedRequest(details.url) });
  });
  let job, progress, saved, failure = '';
  const target = buildTarget(process.platform, process.arch, app.runningUnderARM64Translation, app.getPath('exe'));
  const snapshot = state => ({ ...state, progress, downloaded: saved && saved.digest === state.latest?.digest ? saved.name : undefined, failure });
  const notify = state => {
    const win = activeWindow();
    if (win && !win.isDestroyed() && trusted(win.webContents.mainFrame))
      win.webContents.send('updates:state', snapshot(state));
  };
  const service = createUpdates({
    dir: app.getPath('userData'), version: app.getVersion(), target, notify,
    request: (url, options) => ses.fetch(url, options),
  });

  async function onIdle() {
    const u = await service;
    if (activeWindow() && u.due() && !job && !firmwareBusy()) await u.check();
  }
  // No network request until a manual check or explicit opt-in. A long-running
  // app checks the clock periodically, even while the renderer is throttled.
  const initial = setTimeout(onIdle, 10_000);
  const interval = setInterval(onIdle, 15 * 60_000);
  initial.unref(); interval.unref();
  app.once('before-quit', () => { clearTimeout(initial); clearInterval(interval); job?.abort(); });

  function handle(channel, action) {
    ipcMain.handle('updates:' + channel, async (event, ...args) => {
      const u = await service;
      if (!trusted(event.senderFrame)) throw new Error('Invalid update request.');
      await action(u, ...args);
      return snapshot(u.state());
    });
  }
  handle('get', () => {});
  handle('check', async u => {
    if (job || firmwareBusy()) return;
    failure = '';
    await u.check();
  });
  handle('preferences', async (u, automatic, previews) => {
    if (job) return;
    failure = '';
    await u.configure(automatic, previews);
    await onIdle();
  });
  handle('notes', u => shell.openExternal(u.notes()));
  handle('reveal', () => { if (saved) shell.showItemInFolder(saved.file); });
  handle('cancel', () => job?.abort());
  handle('download', async u => {
    if (job || firmwareBusy()) return;
    const controller = new AbortController();
    job = controller;
    failure = ''; progress = 'preparing'; saved = undefined;
    const report = next => { progress = next; notify(u.state()); };
    notify(u.state());
    try {
      const asset = await u.downloadAsset();
      if (firmwareBusy()) throw new Error('Controller busy.');
      const file = await downloadArchive(ses, app.getPath('downloads'), asset, report, controller.signal);
      saved = { name: asset.name, digest: asset.digest, file };
    } catch (err) {
      if (!controller.signal.aborted) failure = err.message?.includes('SHA-256') ?
        'The archive failed SHA-256 verification. Do not use this file.' :
        'The download could not be verified. Check the connection and space in Downloads, or use GitHub Releases.';
    } finally {
      job = undefined; progress = undefined;
      notify(u.state());
    }
  });
  return { cancel() { job?.abort(); } };
}

module.exports = { registerUpdates };
