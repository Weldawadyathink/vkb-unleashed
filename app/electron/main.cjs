'use strict';

const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, powerSaveBlocker, protocol, session, shell, Tray } = require('electron');
const path = require('node:path');
const { readFile } = require('node:fs/promises');
const { pickedGame, running, snapshot, gameWatches } = require('./game-processes.cjs');
const { HOME, VENDOR, LINKS, isUnleashed, assetPath, hidOptions, validRequest } = require('./policy.cjs');
const { backgroundControls } = require('./background.cjs');
const { modifierInput } = require('./modifier-input.cjs');
const { registerUpdates } = require('./update-service.cjs');
const { readStrings } = require('./usb-strings.cjs');

protocol.registerSchemesAsPrivileged([{ scheme: 'vkb', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.setName('VKB Unleashed');

const root = path.join(__dirname, '..', 'dist');
const helpers = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '../build');
const scanGames = names => snapshot(names, process.platform, undefined, helpers);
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
  ipcMain.handle('device:strings', readStrings(helpers, granted, trusted));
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
    if (!mainWindow.isVisible() || mainWindow.isMinimized()) sessions.show();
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

const sessions = backgroundControls({
  window: () => mainWindow, blocked: () => firmwareBlocker !== undefined,
  platform: process.platform, menu: items => Menu.buildFromTemplate(items),
  applicationMenu: () => Menu.getApplicationMenu(),
  makeTray() {
    const mac = process.platform === 'darwin';
    const file = mac ? 'trayTemplate.png' : process.platform === 'win32' ? 'icon.ico' : 'icon.png';
    const source = path.join(__dirname, '..', 'build', file);
    if (process.platform === 'win32') return new Tray(source);
    const image = nativeImage.createFromPath(source);
    if (image.isEmpty()) throw new Error('Tray image is missing.');
    if (mac) image.setTemplateImage(true);
    return new Tray(mac ? image : image.resize({ width: 22, height: 22 }));
  },
  stopGames: () => pauseGames(),
  stopLink() {
    if (trusted(mainWindow?.webContents.mainFrame)) mainWindow.webContents.send('link:stop');
  },
});
const { stop: stopWatching, watch: watchGames, pause: pauseGames } =
  gameWatches(trusted, { count: sessions.games, scan: scanGames });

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
      sessions.clear();
      stopWatching();
      stopModifierInput();
      finishFirmware();
      win.webContents.setBackgroundThrottling(true);
    }
  });
  win.webContents.on('render-process-gone', () => { sessions.clear(); stopWatching(); stopModifierInput(); finishFirmware(); updates?.cancel(); });
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (LINKS.has(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-prevent-unload', event => {
    sessions.show();
    if (dialog.showMessageBoxSync(win, { type: 'warning', message: 'Close VKB Unleashed?',
      detail: 'There are unsaved changes or a device operation in progress. Closing during a transfer can interrupt it.',
      buttons: ['Keep open', 'Close anyway'], defaultId: 0, cancelId: 0 }) === 1) event.preventDefault();
  });
  win.once('ready-to-show', () => win.show());
  win.on('close', event => { if (firmwareBlocker !== undefined) event.preventDefault(); });
  win.on('closed', () => {
    mainWindow = undefined;
    sessions.clear(); finishFirmware(); stopWatching(); stopModifierInput(); updates?.cancel();
  });
  void win.loadURL(HOME);
}

function ready() {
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
  let pickingGame = false;
  ipcMain.handle('games:choose', async event => {
    if (!trusted(event.senderFrame) || pickingGame) throw new Error('Game picker unavailable.');
    pickingGame = true;
    try {
      const options = { title: 'Choose a game executable', properties: ['openFile'], dontAddToRecent: true };
      if (process.platform === 'win32') options.filters = [{ name: 'Applications', extensions: ['exe'] }];
      const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, options);
      if (canceled || !trusted(event.senderFrame)) return;
      return await pickedGame(filePaths[0], process.platform);
    } finally { pickingGame = false; }
  });
  ipcMain.handle('games:running', (event, names) => {
    if (!trusted(event.senderFrame) || !validRequest(names)) throw new Error('Invalid game request.');
    return running(names, scanGames);
  });
  ipcMain.on('session:attention', (event, needed) => {
    if (trusted(event.senderFrame) && typeof needed === 'boolean') sessions.attention(needed);
  });
  ipcMain.handle('session:background', event => {
    if (!trusted(event.senderFrame) || !sessions.background()) throw new Error('Keep the app visible until the session is ready.');
  });
  ipcMain.handle('link:active', (event, active, modifiers = false) => {
    if (!trusted(event.senderFrame) || typeof active !== 'boolean' || typeof modifiers !== 'boolean' ||
        (active && firmwareBlocker !== undefined)) throw new Error('Invalid link request.');
    stopModifierInput();
    modifierMode = active && modifiers;
    sessions.link(active);
    event.sender.setBackgroundThrottling(!active && firmwareBlocker === undefined);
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
    { role: 'windowMenu' }, { label: 'Session', submenu: sessions.items() },
    { label: 'Help', submenu: [
      { id: 'show-guide', label: 'VKB Unleashed Help', click() {
        if (mainWindow && trusted(mainWindow.webContents.mainFrame)) mainWindow.webContents.send('help:show');
      } },
      { label: 'App Updates…', click() {
        if (mainWindow && trusted(mainWindow.webContents.mainFrame)) mainWindow.webContents.send('updates:show');
      } },
    ] },
  ]));
  createWindow();
  app.on('activate', () => { if (!mainWindow) createWindow(); else sessions.show(); });
}

// A second launch should recover a hidden window, without opening another
// writer against the same profiles or duplicating active USB sessions.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (mainWindow) sessions.show();
    else if (app.isReady() && updates) createWindow();
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.whenReady().then(ready);
} else app.quit();
