import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import net from 'node:net';
import { once } from 'node:events';
import { zipSync } from 'fflate';

const data = await mkdtemp(path.join(tmpdir(), 'vkb-unleashed-smoke-'));
const binary = { linux: 'VKB Unleashed', darwin: 'VKB Unleashed.app/Contents/MacOS/VKB Unleashed', win32: 'VKB Unleashed.exe' };
const executablePath = process.env.UNLEASHED_PACKAGED
  ? path.resolve('release', 'VKB Unleashed-' + process.platform + '-' + process.arch, binary[process.platform])
  : process.env.UNLEASHED_EXE;
const args = ['--user-data-dir=' + data];
if (!executablePath) args.push('.');
const sandbox = process.env.UNLEASHED_REQUIRE_SANDBOX === '1';
function stage(name) { console.log('Desktop test · ' + name); }
let instance;
try {
  stage('Launch ' + process.platform + ' ' + process.arch);
  instance = await electron.launch({ executablePath, args, timeout: 30000, chromiumSandbox: sandbox });
  const win = await instance.firstWindow({ timeout: 30000 });
  win.setDefaultTimeout(20000);
  stage('Local origin and USB helper');
  if (sandbox) assert.equal(await instance.evaluate(({ app }) => app.commandLine.hasSwitch('no-sandbox')), false);
  const errors = [];
  win.on('pageerror', e => errors.push(e.message));
  win.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  await win.locator('h1').first().waitFor({ timeout: 10000 });
  const details = await win.evaluate(async () => ({
    secure: isSecureContext, url: location.href, hid: !!navigator.hid, node: typeof window.require,
    platform: window.unleashed?.platform,
    matches: await window.unleashed?.running(['nothing-running-vkb-test']),
    blocked: await fetch('/electron/main.cjs').then(r => r.status),
  }));
  assert.deepEqual(details, { secure: true, url: 'vkb://unleashed/', hid: true, node: 'undefined', platform: process.platform, matches: [], blocked: 404 });
  const notices = await win.evaluate(() => fetch('/licenses.txt').then(r => r.text()));
  assert.ok(notices.includes('Sumeet Padavala'));
  assert.ok(notices.includes('fflate\n\nMIT License'));
  await assert.rejects(win.evaluate(() => window.unleashed.usbStrings(0x200, 'info')), /USB picker/);
  if (executablePath) {
    const resources = await instance.evaluate(() => process.resourcesPath);
    const helper = path.join(resources, process.platform === 'win32' ? 'usb-info.exe' : 'usb-info');
    assert.equal(execFileSync(helper, ['--check'], { encoding: 'ascii', timeout: 15000 }).trim(), '12 58005400');
  }
  // Exercise the same menu callbacks as the tray, including on headless
  // runners without a notification area. No window can be hidden while idle.
  const sessionCommand = (name, click = false) => instance.evaluate(({ Menu }, { name, click }) => {
    const entry = Menu.getApplicationMenu().getMenuItemById('session-' + name);
    if (click && entry.enabled) entry.click();
    return entry.enabled;
  }, { name, click });
  assert.equal(await sessionCommand('background'), false);
  await assert.rejects(win.evaluate(() => window.unleashed.background()), /until the session is ready/);
  stage('Update preferences and offline help');
  const initial = await win.evaluate(() => window.unleashed.updates.get());
  if (executablePath === '/opt/vkb-unleashed/vkb-unleashed') assert.equal(initial.target.suffix, 'linux-' + process.arch + '.deb');
  assert.equal(initial.automatic, false);
  assert.equal(initial.previews, true);
  assert.equal(initial.checked, 0);
  assert.equal(initial.target.cpu, await instance.evaluate(({ app }) => app.runningUnderARM64Translation ? 'arm64' : process.arch));
  await win.getByRole('button', { name: 'App updates' }).click({ timeout: 6000 });
  await win.getByRole('checkbox', { name: 'Include preview releases' }).uncheck();
  await win.waitForFunction(async () => !(await window.unleashed.updates.get()).previews);
  await win.getByRole('button', { name: 'Close dialog' }).click();
  await instance.evaluate(({ Menu, session }) => {
    // Simulate an offline response using the same partition as the main process.
    // The packaged smoke test must never depend on a network connection.
    const ses = session.fromPartition('unleashed-updates');
    ses.webRequest.onBeforeRequest((_, callback) => callback({ cancel: true }));
    Menu.getApplicationMenu().items.flatMap(item => item.submenu?.items ?? [])
      .find(item => item.label === 'App Updates…').click();
  });
  await win.getByRole('button', { name: 'Check for updates' }).click({ timeout: 6000 });
  await win.getByText(/Couldn’t check GitHub/).waitFor({ timeout: 6000 });
  const offline = await win.evaluate(() => window.unleashed.updates.get());
  assert.equal(offline.previews, false);
  assert.equal(offline.checked, 0);
  assert.match(offline.error, /GitHub/);
  await win.getByRole('button', { name: 'Close dialog' }).click();
  const openGuide = () => instance.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('show-guide').click());
  await openGuide();
  const guide = win.getByRole('dialog', { name: 'Help' });
  await guide.getByLabel('Search help').fill('Install the verified download');
  await guide.getByLabel('Search help').press('Enter');
  await guide.locator('h3[data-current]').filter({ hasText: 'Install the verified download' }).waitFor({ timeout: 6000 });
  await guide.getByRole('button', { name: 'Close dialog' }).click();
  await win.getByRole('button', { name: /Controller tester/ }).click();
  await win.getByRole('button', { name: 'Choose USB device' }).waitFor({ timeout: 6000 });
  await openGuide();
  await guide.locator('h3[data-current]').filter({ hasText: 'Controller tester' }).waitFor({ timeout: 6000 });
  await guide.getByRole('button', { name: 'Close dialog' }).click();
  stage('Replay, game matching and library import');
  // Verify the replay worker also runs under the packaged custom protocol and CSP.
  await win.getByLabel('Choose input recording').setInputFiles({ name: 'flight.csv', mimeType: 'text/csv',
    buffer: Buffer.from('time_ms,source,axes,button_levels\n0,Gamepad,0 1,0\n10,Gamepad,0.5 -1,1') });
  await win.getByText('Offline replay').waitFor({ timeout: 6000 });
  await win.getByRole('button', { name: 'Last sample' }).click();
  await win.locator('button[aria-label="Button 1"][aria-pressed="true"]').waitFor({ timeout: 6000 });
  await win.getByRole('button', { name: 'Controllers', exact: true }).click();
  await win.getByRole('button', { name: 'Home' }).click();
  const ownName = path.basename(await instance.evaluate(({ app }) => app.getPath('exe')));
  const matches = await win.evaluate(name => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Game matcher did not respond')), 10000);
    let other, first = false;
    const stop = window.unleashed.watch([name, 'nothing-running-vkb-test'], names => {
      if (!first || !other) { first = true; return; }
      clearTimeout(timer);
      stop();
      resolve([names, other]);
    });
    const stopOther = window.unleashed.watch(['nothing-running-vkb-test'], names => {
      stopOther();
      other = names;
    });
  }), ownName);
  assert.deepEqual(matches, [[ownName], []]);
  await win.getByRole('button', { name: /try (the )?demo/i }).first().click();
  await win.getByText(/Gladiator EVO R/).first().waitFor({ timeout: 8000 });
  // Exercise a second worker doing an IndexedDB transaction under vkb://
  // from an independent fixture, without invoking a native download dialog.
  const bank = Buffer.alloc(1024, 0xff);
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const manifest = Buffer.from(JSON.stringify({ format: 'vkb-unleashed/library/1', created: 1, items: [{
    name: 'Spare', type: 'macro', device: 'Demo', created: 1, updated: 1, description: '', backup: false,
    path: 'macros/0001.mcr', sha256: sha(bank),
  }] }));
  const archive = zipSync({ 'library.json': manifest, 'library.sha256': Buffer.from(sha(manifest)), 'macros/0001.mcr': bank }, { level: 0 });
  await win.getByRole('button', { name: 'Profile library', exact: true }).click();
  await win.getByRole('button', { name: 'Transfer library' }).click();
  await win.getByRole('button', { name: 'Import', exact: true }).click({ timeout: 6000 });
  await win.getByLabel('Choose library ZIP').setInputFiles({ name: 'library.zip', mimeType: 'application/zip', buffer: Buffer.from(archive) });
  await win.getByRole('button', { name: 'Import selected copies' }).click({ timeout: 6000 });
  await win.getByText(/Added 1 · Renamed 0 · Skipped 0/).waitFor({ timeout: 6000 });
  await win.getByRole('button', { name: 'Close dialog' }).click();
  await win.getByRole('button', { name: 'Axes', exact: true }).first().click();
  await win.getByRole('heading', { name: 'Axes', exact: true }).first().waitFor();
  await win.getByRole('button', { name: 'Buttons', exact: true }).first().click();
  await win.getByLabel('Physical function', { exact: true }).waitFor({ timeout: 6000 });
  await win.getByRole('button', { name: 'Device settings', exact: true }).first().click();
  await win.getByLabel('Virtual keyboard', { exact: true }).waitFor({ timeout: 6000 });
  await win.getByRole('button', { name: 'Macros', exact: true }).first().click();
  await win.getByRole('heading', { name: 'Macro 1', exact: true }).first().waitFor({ timeout: 6000 });
  stage('T-Link, firmware rehearsal and PDF export');
  await win.getByRole('button', { name: 'T-Link', exact: true }).first().click();
  await win.getByRole('button', { name: 'Start link' }).click({ timeout: 6000 });
  await win.getByRole('button', { name: 'Hold Brake' }).waitFor({ timeout: 6000 });
  const throttled = () => instance.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getBackgroundThrottling());
  assert.equal(await throttled(), false);
  assert.equal(await sessionCommand('stop-games'), false);
  assert.equal(await sessionCommand('stop-link'), true);
  await win.getByRole('button', { name: 'Run in background' }).click();
  await sessionCommand('stop-link', true);
  await win.getByText('T-Link stopped. Sent a neutral button report.').first().waitFor({ timeout: 6000 });
  assert.equal(await throttled(), true);
  assert.equal(await sessionCommand('stop-link'), false);
  await win.getByRole('button', { name: 'Firmware', exact: true }).first().click();
  await win.getByRole('button', { name: 'Rehearse update' }).click({ timeout: 6000 });
  await win.getByRole('textbox', { name: 'Confirm firmware model' }).fill('DEMO', { timeout: 6000 });
  await win.getByRole('button', { name: 'Run rehearsal' }).click();
  await win.locator('.work-page').getByText(/Rehearsal passed/).first().waitFor({ timeout: 6000 });
  assert.equal(await throttled(), true);
  await win.getByRole('button', { name: 'Device report', exact: true }).click();
  await win.getByRole('table', { name: 'Button assignments' }).waitFor({ timeout: 6000 });
  await win.getByRole('button', { name: 'Save PDF' }).waitFor();
  const pdf = await win.evaluate(async () => {
    const data = await window.unleashed.reportPdf();
    return { length: data.length, header: new TextDecoder().decode(data.slice(0, 5)) };
  });
  assert.equal(pdf.header, '%PDF-');
  assert.ok(pdf.length > 10000);

  await win.getByRole('button', { name: 'Record game actions' }).click();
  await win.getByLabel('Sheet title').fill('Demo actions');
  await win.getByLabel('Line 10 Normal action', { exact: true }).fill('Primary fire');
  await win.getByRole('button', { name: 'Save sheet', exact: true }).click();
  await win.getByRole('button', { name: 'Save locally', exact: true }).click();
  await win.getByText('Saved “Demo actions” in Sheets.').waitFor({ timeout: 6000 });
  await win.getByRole('button', { name: 'Stick diagram' }).click();
  await win.locator('.binding-picture').getByText('Primary fire', { exact: true }).waitFor({ timeout: 6000 });
  const diagram = await win.evaluate(async () => {
    const data = await window.unleashed.reportPdf();
    return { length: data.length, header: new TextDecoder().decode(data.slice(0, 5)) };
  });
  assert.equal(diagram.header, '%PDF-');
  assert.ok(diagram.length > 20000);

  stage('Game rules and diagnostics');
  // Use a process we know is running on every platform to exercise the real desktop watcher.
  const button = name => win.getByRole('button', { name, exact: true });
  await button('Game profiles').click();
  await button('Read onboard profiles').click();
  await win.getByText('2 stored profiles').waitFor({ timeout: 6000 });
  await button('Add rule').click();
  // Return our running app from the native selection dialog. The IPC handler
  // must resolve an actual macOS bundle and expose just its executable name.
  await instance.evaluate(({ app, dialog }) => {
    const original = dialog.showOpenDialog;
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original;
      const file = app.getPath('exe');
      return { canceled: false, filePaths: [process.platform === 'darwin' ? file.split('/Contents/MacOS/')[0] : file] };
    };
  });
  await button('Choose game').click({ timeout: 6000 });
  await win.waitForFunction(name => Array.from(document.querySelectorAll('dialog input')).some(i => i.value === name),
    ownName, { timeout: 6000 });
  await button('Test match').click();
  await win.getByText('Running now · ' + ownName, { exact: true }).waitFor({ timeout: 6000 });
  await win.locator('dialog select').selectOption('slot:2');
  await button('Verify slot 2').click();
  await button('Save rule').click();
  await button('Test rules').click();
  await win.getByText('First match · ' + ownName, { exact: true }).waitFor({ timeout: 6000 });
  await button('Start watching').click();
  await button('Enable for this session').click();
  await win.getByText(ownName + ' · Slot 2 is active.', { exact: true }).waitFor({ timeout: 19000 });
  assert.equal(await sessionCommand('stop-games'), true);
  assert.equal(await sessionCommand('stop-link'), false);
  await button('Run in background').click();
  await sessionCommand('stop-games', true);
  await button('Start watching').waitFor({ timeout: 6000 });
  assert.equal(await sessionCommand('background'), false);
  await button('Open Diagnostics').click();
  await button('Switch to slot 0').click({ timeout: 8000 });
  await win.getByLabel(/I have checked this profile/).check();
  await button('Activate slot 0').click();
  await win.getByText('Active slot 0', { exact: true }).waitFor({ timeout: 6000 });
  await win.getByLabel('Include RAM comparison').check();
  await win.getByLabel('Include macro bank').check();
  await button('Run read-only checks').click();
  await win.getByText('Preview check report').click({ timeout: 12000 });
  const report = JSON.parse(await win.locator('.check-json').innerText());
  assert.equal(report.environment, 'desktop');
  assert.equal(report.source, 'simulation');
  assert.equal(report.format, 'XT2');
  assert.deepEqual(report.results.map(r => r.status), Array(5).fill('pass'));
  assert.doesNotMatch(JSON.stringify(report), /Gladiator|EVO|productName|serial|profileName/);
  await win.getByRole('button', { name: 'Close workspace' }).click();
  // Check that the combined library worker can see the imported bank and
  // locally stored rules under the packaged origin without exporting IDs.
  await button('Library backup').click();
  const collection = win.getByRole('dialog', { name: 'Library backup' });
  const personal = collection.getByRole('checkbox', { name: /Game rules/ });
  await personal.waitFor({ timeout: 9000 });
  assert.equal(await personal.isChecked(), false);
  assert.equal(await collection.getByRole('checkbox', { name: /Spare/ }).isChecked(), true);
  await button('Done').click();
  stage('Dual Gladiators, binding sheet and grip modules');
  // Exercise both input streams and the lazy-loaded left outline on the
  // packaged origin. A local insert choice must not change the other hand.
  await button('Choose a demo controller').click();
  await win.getByRole('button', { name: /^Dual Gladiators/ }).click();
  const leftGrip = win.getByRole('region', { name: 'Left Gladiator' });
  const rightGrip = win.getByRole('region', { name: 'Right Gladiator' });
  for (const hand of [leftGrip, rightGrip]) {
    await hand.getByText('Normal', { exact: true }).waitFor({ timeout: 8000 });
    await hand.getByRole('button', { name: /Demo controls/ }).click();
  }
  await leftGrip.getByRole('button', { name: 'Trigger 1', exact: true }).click();
  await rightGrip.getByRole('button', { name: 'A2', exact: true }).click();
  await leftGrip.locator('.dual-readings').getByText('10 · Trigger 1').waitFor({ timeout: 6000 });
  await rightGrip.locator('.dual-readings').getByText('12 · A2').waitFor({ timeout: 6000 });
  await leftGrip.getByRole('button', { name: 'Grip and base' }).click();
  await button('Standard').click();
  await button('Use this layout').click();
  await leftGrip.getByRole('button', { name: 'A1 · four-way hat' }).waitFor({ timeout: 6000 });
  await rightGrip.getByRole('button', { name: 'A1 · mini-stick' }).waitFor({ timeout: 6000 });
  await button('Both binding sheets').click();
  const combined = win.getByRole('group', { name: 'Dual Gladiator assignments' });
  await combined.getByText('A1 · four-way hat').waitFor({ timeout: 8000 });
  await combined.getByText('A1 · mini-stick').waitFor({ timeout: 8000 });
  await button('Save PDF').waitFor();
  const both = await win.evaluate(async () => {
    const bytes = await window.unleashed.reportPdf();
    const text = new TextDecoder('latin1').decode(bytes);
    return { length: bytes.length, header: text.slice(0, 5), pages: text.match(/\/Type\s*\/Page\b/g)?.length };
  });
  assert.equal(both.header, '%PDF-');
  assert.ok(both.length > 20000);
  assert.equal(both.pages, 1);
  await button('Dual Gladiators').click();
  await button('Edit left stick').click();
  await button('Close workspace').click();
  await win.getByRole('region', { name: 'Open workspaces' }).getByRole('button', { name: /Gladiator EVO R/ }).click();
  await button('Close workspace').click();
  await win.getByRole('button', { name: 'Choose a demo controller' }).click();
  await win.getByRole('button', { name: /^STECS Standard/ }).click();
  await win.getByRole('button', { name: 'Read grip modules' }).click({ timeout: 6000 });
  await win.getByRole('button', { name: /^Edit line 42 BRK up/ }).waitFor({ timeout: 6000 });
  // A real TCP connection on loopback, a simulated GNX and the packaged IPC bridge.
  const host = '127.0.0.1';
  const probe = net.createServer().listen({ host, port: 0 });
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  await assert.rejects(win.evaluate(p => window.unleashed.modifierInput(p, () => {}), port), /Start a modifier link/);
  await button('Close workspace').click();
  stage('V20 offline library');
  // The dual-record editor uses a separate store on the desktop origin.
  await button('Choose a demo controller').click();
  await win.getByRole('button', { name: /^NJoy32 V20/ }).click();
  await button('Boolean record 1').click({ timeout: 8000 });
  await button('Profile rule 1').click();
  assert.equal(await win.getByLabel('LED number', { exact: true }).inputValue(), '9');
  await win.getByLabel('LED number', { exact: true }).fill('119');
  await button('Save to library').click();
  await win.getByLabel('Profile name', { exact: true }).fill('Practice chord');
  await button('Save copy').click();
  await win.getByText('Saved locally', { exact: true }).waitFor({ timeout: 6000 });
  await button('Open another pair').click();
  await button('V20 library').click();
  await button('Open').click();
  await button('Boolean record 1').click();
  await button('Profile rule 1').click();
  assert.equal(await win.getByLabel('LED number', { exact: true }).inputValue(), '119');
  assert.equal(await button('Review write').count(), 0);
  await button('Back to home').click();
  await button('Choose a demo controller').click();
  await win.getByRole('button', { name: /^GNX USB Controller/ }).click();
  await button('Z-Link').click();
  await button('Host modifiers').click();
  const local = win.getByLabel('Accept VKB-Link modifiers from a local program');
  assert.equal(await local.isChecked(), false);
  await local.check();
  await win.getByLabel('Local TCP port').fill(String(port));
  stage('Modifier input on loopback');
  await win.getByLabel('Local TCP port').blur();
  await button('Start modifier link').click();
  await win.getByText(host + ':' + port, { exact: true }).waitFor({ timeout: 6000 });
  assert.equal(await throttled(), false);
  const connect = async () => {
    const socket = net.createConnection({ host, port });
    socket.on('error', () => {});
    await once(socket, 'connect');
    return socket;
  };
  const client = await connect();
  client.write(Buffer.from([0xa5, 0x0d, 0, 3, 2, 64]));
  await win.getByRole('dialog').getByText('Client connected').waitFor({ timeout: 6000 });
  await button('Sub 7').getByText('Held').waitFor({ timeout: 6000 });
  await button('Shift 2').click();
  client.destroy();
  await button('Sub 7').getByText('Off').waitFor({ timeout: 6000 });
  await button('Shift 2').getByText('Latched').waitFor({ timeout: 6000 });
  const last = await connect();
  last.write(Buffer.from([0xa5, 0x0d, 0, 3, 1, 0]));
  await button('Shift 1').getByText('Held').waitFor({ timeout: 6000 });
  await button('Stop modifier link').click();
  await win.getByText(/All global modifiers released/).first().waitFor({ timeout: 6000 });
  assert.equal(await throttled(), true);
  assert.equal(await local.isChecked(), false);
  await assert.rejects(connect());
  assert.deepEqual(errors, []);
  stage('Close the test instance');
} catch (error) {
  // Emit the actual failure before requesting shutdown. Closing an unsaved
  // draft can bring up a native confirmation that blocks Electron's main loop.
  console.error(error);
  throw error;
} finally {
  try {
    if (instance) {
      const child = instance.process();
      const limit = setTimeout(() => {
        console.error('The disposable Electron test instance did not exit in 15 seconds.');
        process.exitCode = 1;
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      }, 15000);
      try { await instance.close(); }
      finally { clearTimeout(limit); }
    }
  } finally {
    await rm(data, { recursive: true, force: true, maxRetries: 4 });
  }
}
if (!process.exitCode) console.log('Desktop smoke test passed', process.platform, process.arch);
