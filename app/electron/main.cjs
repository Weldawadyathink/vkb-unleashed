'use strict';

const { app, BrowserWindow, dialog, ipcMain, Menu, powerSaveBlocker, protocol, session, shell } = require('electron');
const path = require('node:path');
const { readFile } = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { HOME, VENDOR, LINKS, isUnleashed, assetPath, hidOptions, processNames, validRequest } = require('./policy.cjs');
const { modifierInput } = require('./modifier-input.cjs');
const { registerUpdates } = require('./update-service.cjs');
const { readStrings } = require('./usb-strings.cjs');

protocol.registerSchemesAsPrivileged([{ scheme: 'vkb', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.setName('VKB Unleashed');

const root = path.join(__dirname, '..', 'dist');
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.txt': 'text/plain' };

async function serve({ url, method }) {
  const asset = assetPath(url);
  if (!asset || method !== 'GET') return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(path.join(root, asset)), {
      headers: {
        'Content-Type': mime[path.extname(asset)],
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; connect-src 'self'",
      },
    });
  } catch { return new Response(null, { status: 404 }); }
}

let mainWindow, updates;
function trusted(frame) {
  return !!frame && !frame.isDestroyed() && frame === mainWindow?.webContents.mainFrame && isUnleashed(frame.url);
}

function configureDevices(ses) {
  // Remember the selected product only in this window. The renderer verifies the physical UID after a reboot.
  const granted = new Set();
  ipcMain.handle('device:strings', readStrings(app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '../build'),
    granted, trusted));
  ses.setPermissionCheckHandler((contents, permission, origin, details) =>
    permission === 'hid' && contents === mainWindow?.webContents && isUnleashed(details.securityOrigin || origin));
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(permission === 'hid' && contents === mainWindow?.webContents && isUnleashed(details.requestingUrl));
  });
  ses.setDevicePermissionHandler(({ deviceType, device, origin }) =>
    deviceType === 'hid' && isUnleashed(origin) && device.vendorId === VENDOR && granted.has(device.productId));
  ses.on('hid-device-revoked', (_event, { device }) => granted.delete(device.productId));
  ses.on('select-hid-device', async (event, details, callback) => {
    event.preventDefault();
    if (!trusted(details.frame)) return callback('');
    const options = hidOptions(details.deviceList);
    let id = '';
    try {
      if (!options.length) {
        await dialog.showMessageBox(mainWindow, { type: 'info', message: 'No VKB devices found',
          detail: 'Connect a controller directly over USB and try again. On Linux, check the hidraw permissions.' });
      } else {
        const { response } = await dialog.showMessageBox(mainWindow, {
          type: 'question', title: app.name, message: 'Choose a VKB device',
          detail: 'Allow access to this product for this session. You will review configuration changes before writing.',
          buttons: [...options.map(o => o.label), 'Cancel'], cancelId: options.length, defaultId: options.length,
        });
        if (options[response] && trusted(details.frame)) {
          granted.add(options[response].product);
          id = options[response].id;
        }
      }
    } finally { callback(id); }
  });
  app.on('window-all-closed', () => granted.clear());
}

// No renderer-controlled command or argument. Only names the user asked to match cross the bridge.
let cached, refreshed = 0;
async function running(names) {
  if (!names.length) return [];
  if (!cached || Date.now() - refreshed > 2500) {
    const win = process.platform === 'win32', mac = process.platform === 'darwin';
    const command = win ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tasklist.exe') : mac ? '/bin/ps' : '/usr/bin/ps';
    const args = win ? ['/fo', 'csv', '/nh'] : mac ? ['-ax', '-o', 'comm='] : ['-e', '-o', 'exe='];
    refreshed = Date.now();
    cached = promisify(execFile)(command, args, { windowsHide: true, timeout: 3000, maxBuffer: 4 * 1024 * 1024 })
      .then(({ stdout }) => processNames(stdout, process.platform))
      .catch(() => { cached = null; throw new Error('Unable to check running games.'); });
  }
  const found = await cached;
  return names.filter(name => found.has(name.toLowerCase()));
}

// Poll in the main process only while armed. A minimized renderer may throttle its own timers.
// Each controller owns a subscription. Nearby ticks share the process snapshot above.
const gameWatches = new Map();
function stopWatching(id) {
  if (id === undefined) {
    for (const watch of gameWatches.values()) clearTimeout(watch.timer);
    gameWatches.clear();
  } else {
    clearTimeout(gameWatches.get(id)?.timer);
    gameWatches.delete(id);
  }
}
function watchGames(event, id, names) {
  const frame = event.senderFrame;
  if (!trusted(frame) || !Number.isSafeInteger(id) || !validRequest(names)) return;
  stopWatching(id);
  if (!names.length || gameWatches.size >= 64) {
    frame.send('games:match', id, null);
    return;
  }
  const watch = {};
  gameWatches.set(id, watch);
  const tick = async () => {
    const matches = await running(names).catch(() => null);
    if (gameWatches.get(id) !== watch) return;
    if (!trusted(frame)) { stopWatching(id); return; }
    frame.send('games:match', id, matches);
    if (matches) watch.timer = setTimeout(tick, 4000);
    else stopWatching(id);
  };
  void tick();
}

let receiver, modifierMode = false;
function stopModifierInput() {
  modifierMode = false;
  receiver?.close();
  receiver = undefined;
}

let firmwareBlocker;
function finishFirmware() {
  if (firmwareBlocker !== undefined) powerSaveBlocker.stop(firmwareBlocker);
  firmwareBlocker = undefined;
}
function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 960, minWidth: 760, minHeight: 580, show: false, backgroundColor: '#0b1118',
    title: app.name, autoHideMenuBar: true, icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true,
      nodeIntegration: false, webSecurity: true, webviewTag: false, devTools: !app.isPackaged },
  });
  mainWindow = win;
  win.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) {
      stopWatching();
      stopModifierInput();
      finishFirmware();
      win.webContents.setBackgroundThrottling(true);
    }
  });
  win.webContents.on('render-process-gone', () => { stopWatching(); stopModifierInput(); finishFirmware(); updates?.cancel(); });
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (LINKS.has(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-prevent-unload', event => {
    if (dialog.showMessageBoxSync(win, { type: 'warning', message: 'Close VKB Unleashed?',
      detail: 'There are unsaved changes or a device operation in progress. Closing during a transfer can interrupt it.',
      buttons: ['Keep open', 'Close anyway'], defaultId: 0, cancelId: 0 }) === 1) event.preventDefault();
  });
  win.once('ready-to-show', () => win.show());
  win.on('close', event => { if (firmwareBlocker !== undefined) event.preventDefault(); });
  win.on('closed', () => { finishFirmware(); stopWatching(); stopModifierInput(); updates?.cancel(); mainWindow = undefined; });
  void win.loadURL(HOME);
}

app.whenReady().then(() => {
  protocol.handle('vkb', serve);
  configureDevices(session.defaultSession);
  updates = registerUpdates(trusted, () => mainWindow, () => firmwareBlocker !== undefined);
  let printing = false;
  ipcMain.handle('report:pdf', async event => {
    if (!trusted(event.senderFrame) || printing) throw new Error('This window cannot export a PDF right now.');
    printing = true;
    try {
      const bytes = await event.sender.printToPDF({ pageSize: 'A4', preferCSSPageSize: true, generateTaggedPDF: true });
      return new Uint8Array(bytes);
    } finally { printing = false; }
  });
  ipcMain.handle('games:running', (event, names) => {
    if (!trusted(event.senderFrame) || !validRequest(names)) throw new Error('Invalid game request.');
    return running(names);
  });
  ipcMain.handle('link:active', (event, active, modifiers = false) => {
    if (!trusted(event.senderFrame) || typeof active !== 'boolean' || typeof modifiers !== 'boolean' ||
        (active && firmwareBlocker !== undefined)) throw new Error('Invalid link request.');
    stopModifierInput();
    modifierMode = active && modifiers;
    event.sender.setBackgroundThrottling(!active);
  });
  ipcMain.handle('link:input', async (event, id, port) => {
    const frame = event.senderFrame;
    if (!trusted(frame) || !modifierMode || receiver || !Number.isSafeInteger(id) || id < 1)
      throw new Error('Start a modifier link before opening local input.');
    const input = modifierInput(state => {
      if (receiver !== input) return;
      if (!trusted(frame)) { stopModifierInput(); return; }
      frame.send('link:state', id, state);
    });
    receiver = input;
    try { await input.start(port); }
    catch (error) {
      if (receiver === input) stopModifierInput();
      throw error;
    }
  });
  ipcMain.handle('firmware:active', (event, active) => {
    if (!trusted(event.senderFrame) || typeof active !== 'boolean') throw new Error('Invalid firmware request.');
    if (active) {
      stopModifierInput();
      if (firmwareBlocker === undefined) firmwareBlocker = powerSaveBlocker.start('prevent-app-suspension');
    } else finishFirmware();
    event.sender.setBackgroundThrottling(!active);
  });
  ipcMain.on('games:watch', watchGames);
  ipcMain.on('games:stop', (event, id) => {
    if (trusted(event.senderFrame) && Number.isSafeInteger(id)) stopWatching(id);
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' }, { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
    { label: 'Help', submenu: [{ label: 'App Updates…', click() {
      if (mainWindow && trusted(mainWindow.webContents.mainFrame)) mainWindow.webContents.send('updates:show');
    } }] },
  ]));
  createWindow();
  app.on('activate', () => { if (!mainWindow) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
