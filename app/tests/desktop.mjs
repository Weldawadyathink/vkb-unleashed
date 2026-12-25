import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';

const data = await mkdtemp(path.join(tmpdir(), 'vkb-studio-smoke-'));
const binary = { linux: 'VKB Studio', darwin: 'VKB Studio.app/Contents/MacOS/VKB Studio', win32: 'VKB Studio.exe' };
const executablePath = process.env.STUDIO_PACKAGED
  ? path.resolve('release', 'VKB Studio-' + process.platform + '-' + process.arch, binary[process.platform])
  : process.env.STUDIO_EXE;
const args = ['--user-data-dir=' + data];
if (!executablePath) args.push('.');
const instance = await electron.launch({ executablePath, args, timeout: 30000 });
try {
  const win = await instance.firstWindow();
  const errors = [];
  win.on('pageerror', e => errors.push(e.message));
  win.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  await win.locator('h1').first().waitFor({ timeout: 10000 });
  const details = await win.evaluate(async () => ({
    secure: isSecureContext, url: location.href, hid: !!navigator.hid, node: typeof window.require,
    platform: window.studio?.platform,
    matches: await window.studio?.running(['nothing-running-vkb-test']),
    blocked: await fetch('/electron/main.cjs').then(r => r.status),
  }));
  assert.deepEqual(details, { secure: true, url: 'vkb://studio/', hid: true, node: 'undefined', platform: process.platform, matches: [], blocked: 404 });
  await win.getByRole('button', { name: /try (the )?demo/i }).first().click();
  await win.getByText(/Gladiator EVO R/).first().waitFor({ timeout: 8000 });
  await win.getByRole('button', { name: 'Axes', exact: true }).first().click();
  assert.deepEqual(errors, []);
  console.log('Desktop smoke test passed', process.platform, process.arch);
} finally {
  await instance.close();
  await rm(data, { recursive: true, force: true, maxRetries: 4 });
}
