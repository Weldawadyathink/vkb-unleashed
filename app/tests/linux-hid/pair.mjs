// Opt-in Linux integration test. Exercise the packaged app, its HID chooser,
// Chromium and the kernel. The two joysticks and native Electron dialog answers are simulated.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { build } from 'vite';
import { chromium, _electron as electron } from 'playwright';
import assert from 'node:assert/strict';

assert.equal(process.platform, 'linux');
assert.notEqual(process.getuid(), 0, 'Run the app as a regular user');
const verifyWrite = process.argv.includes('--verify-write');
const verifyCalibration = process.argv.includes('--verify-calibration');
assert.ok(!(verifyWrite && verifyCalibration), 'Run the simulated profile and calibration tests separately.');
const exe = process.env.UNLEASHED_EXE || path.resolve('release', 'VKB Unleashed-linux-' + process.arch, 'VKB Unleashed');
const built = await build({ configFile: false, logLevel: 'error', build: {
  write: false, lib: { entry: 'tests/linux-hid/peers.ts', formats: ['es'] },
} });
const chunk = (Array.isArray(built) ? built[0] : built).output.find(o => o.type === 'chunk');
const { pair, cfgEncrypt, withFixedCrc, curveNumberAt, physicalAxisBase } = await import('data:text/javascript;base64,' + Buffer.from(chunk.code).toString('base64'));
const sticks = pair();
const counts = { L: { set: 0, get: 0 }, R: { set: 0, get: 0 } };
const tmp = await mkdtemp(path.join(tmpdir(), 'unleashed-joysticks-'));
const args = ['/usr/bin/python3', '-I', '-S', 'tests/linux-hid/joysticks.py'];
if (process.env.UNLEASHED_TEST_UHID_SUDO === '1') args.unshift('sudo', '-n');
const driver = spawn(args[0], args.slice(1), { stdio: ['pipe', 'pipe', 'inherit'] });
const ended = once(driver, 'exit').catch(error => [undefined, error]);
const web = process.argv.includes('--web');
let instance;
let win;
let pipeError;
driver.stdin.on('error', error => { pipeError = error; });
const send = line => {
  if (driver.stdin.writable) driver.stdin.write(line + '\n');
};
const listening = {};
const lines = createInterface({ input: driver.stdout });
const initial = Promise.withResolvers();
async function serve() {
  for await (const line of lines) {
    const [type, side, code, payload] = line.split(' ');
    if (type === 'ready') {
      assert.match(side, /^[a-f0-9]{16}$/);
      for (const [key, stick] of Object.entries(sticks))
        listening[key] = stick.onInput((id, bytes) => send(key + ' input ' + Buffer.from([id, ...bytes]).toString('hex')));
      initial.resolve(side);
    } else if (type === 'send') {
      counts[side].set++;
      await sticks[side].send(Buffer.from(payload, 'hex'));
      send(side + ' ack ' + code);
    } else {
      assert.equal(type, 'receive');
      counts[side].get++;
      const packet = await sticks[side].receive();
      send(side + ' ' + code + ' ' + Buffer.from([89, ...packet]).toString('hex'));
    }
  }
  initial.reject(new Error('Could not open the virtual joysticks'));
}
const session = serve();
session.catch(e => initial.reject(e));
try {
  const token = await initial.promise;
  if (web) {
    instance = await chromium.launch({ headless: false });
    win = await instance.newPage({ serviceWorkers: 'block' });
    // Give the built static files a secure origin. No network requests.
    await win.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://unleashed.test' || !/^\/[a-zA-Z0-9._/-]*$/.test(url.pathname))
        return route.abort();
      return route.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) });
    });
    await win.goto('https://unleashed.test/');
  } else {
    instance = await electron.launch({ executablePath: exe, args: ['--user-data-dir=' + tmp], timeout: 30000,
      chromiumSandbox: process.env.UNLEASHED_REQUIRE_SANDBOX === '1' });
    win = await instance.firstWindow();
    await win.locator('h1').first().waitFor();
    // Choose only the virtual products with this test's random name. Keep
    // the app's permissions and the browser's USB implementation intact.
    await instance.evaluate(({ dialog }, id) => {
      const hands = ['R', 'L'];
      globalThis.testPrompts = [];
      dialog.showMessageBox = async (_window, options) => {
        const buttons = options.buttons ?? [];
        const hand = hands.shift();
        const expected = 'Unleashed CI EVO ' + hand + ' ' + id;
        const index = buttons.findIndex(name => name.includes(expected));
        globalThis.testPrompts.push({ message: options.message, selected: index, count: buttons.length });
        return { response: index >= 0 ? index : (options.cancelId ?? -1) };
      };
    }, token);
  }
  win.setDefaultTimeout(web ? 60000 : 18000);
  const errors = [];
  win.on('pageerror', err => errors.push(err.message));
  const button = name => win.getByRole('button', { name, exact: true });
  const hand = name => win.getByRole('region', { name: name + ' Gladiator' });
  const click = name => button(name).click();
  await click('Connect two Gladiators');
  for (const [name, side] of [['Choose first stick', 'R'], ['Choose left stick', 'L']]) {
    await click(name);
    if (web) console.log('In Chromium choose Unleashed CI EVO ' + side + ' ' + token);
  }
  await click('Open in Dual Gladiators');
  const right = hand('Right'), left = hand('Left');
  for (const panel of [left, right]) await panel.getByText('Normal', { exact: true }).first().waitFor();
  for (const [side, stick] of Object.entries(sticks)) {
    assert.equal(stick.writes, 0);
    assert.ok(counts[side].get >= 34);
    assert.ok(counts[side].set >= 2);
  }
  console.log('Connected both XT2 joysticks', counts);
  const before = JSON.stringify(counts);
  for (const value of [0, 1, 0.5]) {
    sticks.R.axes[2] = value;
    sticks.R.report();
  }
  for (const line of [1, 2, 3, 4, 35, 36]) sticks.L.tap(line);
  await left.locator('.dual-readings').getByRole('button', { name: /^36 ·/ }).waitFor();
  await right.locator('.travel-check').getByText(/1 of 6 reached/).waitFor();
  await left.locator('.travel-check').getByText(/0 of 6 reached/).waitFor();
  await click('Review both checks');
  const snapshot = JSON.parse(await win.locator('.pair-check-json').textContent());
  assert.equal(snapshot.source, 'device');
  assert.equal(snapshot.left.diagram.base, 'NXT EVO');
  assert.equal(snapshot.right.diagram.grip, 'Premium');
  const changed = snapshot.left.contacts.filter(c => c.state === 'Both ways').map(c => c.control);
  assert.deepEqual(changed.sort(), ['en.a', 'en.b', 'rapid.fire.down', 'rapid.fire.up', 'sw1.down', 'sw1.up']);
  assert.equal(snapshot.right.contacts.every(c => c.state === 'No change'), true);
  assert.equal(snapshot.right.axes[2].status, 'Both ends');
  assert.equal(snapshot.left.axes[2].status, 'Waiting');
  await win.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await click('Return to centre');
  await click('Measure at rest');
  await button('Measure return').waitFor();
  sticks.R.axes[0] = 0.75;
  sticks.R.report();
  await click('Measure return');
  await button('Repeat return').waitFor();
  const centre = JSON.parse(await win.locator('.pair-check-json').textContent());
  assert.equal(centre.first.left.reports >= 2 && centre.returned.right.reports >= 2, true);
  assert.equal(centre.first.left.axes.some(a => a.sensor === 4), false);
  assert.equal(centre.first.right.axes[0].offset, 0);
  assert.equal(centre.returned.right.axes[0].offset, 1023);
  assert.equal(centre.returned.left.axes[0].offset, 0);
  await win.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  listening.L();
  send('L disconnect 0');
  await left.getByText('Disconnected', { exact: true }).waitFor();
  sticks.R.tap(35);
  await right.locator('.dual-readings').getByRole('button', { name: /^35 ·/ }).waitFor();
  await right.locator('.travel-check').getByText(/1 of 6 reached/).waitFor();
  assert.equal(JSON.stringify(counts), before, 'Monitoring sent feature commands');
  console.log('Rapid-fire, switch, encoder, travel, centre and disconnect passed');
  const expected = 'Unleashed CI EVO R ' + token;
  async function requireRightSimulator() {
    const enabled = await win.evaluate(async () => (await navigator.hid.getDevices())
      .filter(d => d.opened).map(d => [d.vendorId, d.productId, d.productName]));
    assert.deepEqual(enabled, [[0x231d, 0x200, expected]]);
    assert.ok((await win.locator('.device-card b').textContent()).includes(expected));
  }
  async function expectBackup(name, original) {
    const backup = path.join(tmp, name + '.cfg');
    if (!web) await instance.evaluate(({ BrowserWindow }, path) => {
      BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_event, item) => item.setSavePath(path));
    }, backup);
    const download = web ? win.waitForEvent('download') : null;
    return async () => {
      if (download) await (await download).saveAs(backup);
      assert.deepEqual(new Uint8Array(await readFile(backup)), cfgEncrypt(original));
    };
  }

  if (verifyWrite) {
    await right.getByRole('button', { name: /Edit right axis 1 / }).click();
    await requireRightSimulator();
    const field = win.getByLabel('Anti-deadzone (%)', { exact: true });
    await field.fill('4.5');
    await win.locator('header.workspace-bar').getByRole('button', { name: /^Review/ }).click();
    const original = sticks.R.flash.slice();
    const checkBackup = await expectBackup('simulated-backup', original);
    await requireRightSimulator();
    await click('Write to controller');
    await win.getByText('Written and verified after restart.').waitFor({ timeout: 20000 });
    await checkBackup();
    assert.equal(await field.inputValue(), '4.5');
    assert.equal(sticks.L.writes, 0);
    assert.equal(sticks.R.writes, 1);
    original[curveNumberAt(0) + 1] = 45;
    assert.deepEqual(sticks.R.flash, withFixedCrc(original));
    assert.equal(sticks.R.slot, 0);
    assert.deepEqual(sticks.R.commands.map(c => [c.name, c.arg]), [['profile', 0], ['profile', 0], ['profile', 0]]);
    console.log('Simulated write, archive, reopen and readback passed', counts.R);
  }

  if (verifyCalibration) {
    // A1 vertical on the right Premium grip. Check cancellation first.
    await right.getByRole('button', { name: 'Calibration', exact: true }).click();
    await requireRightSimulator();
    const original = sticks.R.flash.slice();
    const dialog = win.getByRole('dialog');
    const main = win.getByRole('main');
    await click('Clear selection');
    await win.getByLabel('Axis 6', { exact: true }).check();
    for (const mode of ['cancel', 'finish']) {
      await click('Start calibration');
      await dialog.getByText('Right Gladiator · Space Combat', { exact: true }).waitFor();
      await dialog.getByText('A1 mini-stick', { exact: true }).waitFor();
      assert.match(await dialog.innerText(), /Selected sensors 6/);
      assert.doesNotMatch(await dialog.innerText(), /Base wheel|Grip twist/);
      await dialog.getByLabel(/understand the risks/).check();
      const checkBackup = await expectBackup('before-' + mode, original);
      await requireRightSimulator();
      await dialog.getByRole('button', { name: 'Start calibration' }).click();
      await dialog.locator('.calibration-guide').getByText(/up and down/).waitFor();
      await checkBackup();
      assert.equal(sticks.R.calibrating, true);
      assert.equal(sticks.R.calibrationMask, 1 << 5);
      if (mode === 'cancel') {
        await click('Cancel calibration');
        await requireRightSimulator();
        await click('Cancel and check');
        await main.getByText(/Cancelled. Stored settings match/).waitFor();
        assert.deepEqual(sticks.R.flash, original);
      } else {
        for (const value of [0, 1, 0.5]) {
          sticks.R.axes[5] = value;
          sticks.R.report();
          await win.waitForTimeout(120);
        }
        await dialog.getByRole('checkbox', { name: /full range/ }).check();
        await requireRightSimulator();
        await click('Finish and read back');
        await main.getByText(/Calibration ended. Check/).waitFor({ timeout: 20000 });
        // Only the selected sensor's simulated gain and the checksum may change.
        const result = original.slice();
        result[physicalAxisBase(5) + 4] ^= 1;
        assert.deepEqual(sticks.R.flash, withFixedCrc(result));
      }
      assert.equal(sticks.R.calibrating, false);
      assert.equal(sticks.R.writes, 0);
      assert.equal(sticks.L.writes, 0);
    }
    assert.deepEqual(sticks.R.commands.map(c => c.name), ['profile', 'axes', 'start', 'cancel', 'profile', 'axes', 'start', 'finish']);
    console.log('Simulated A1 vertical calibration, cancellation, backups and restart passed', counts.R);
  }
  assert.deepEqual(errors, []);
} catch (e) {
  if (instance && !web) console.error(await instance.evaluate(() => globalThis.testPrompts).catch(() => []));
  if (win) console.error((await win.locator('body').innerText().catch(() => '')).slice(0, 1100));
  console.error(counts);
  throw e;
} finally {
  for (const off of Object.values(listening)) off();
  await instance?.close().catch(() => {});
  driver.stdin.end();
  const [status, reason] = await ended;
  await rm(tmp, { recursive: true, force: true });
  await session;
  assert.equal(status, 0, 'UHID driver exited early (' + (pipeError || reason || status) + ')');
}
