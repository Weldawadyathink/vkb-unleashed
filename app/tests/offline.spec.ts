import { expect, test, type Page } from '@playwright/test';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { createHash } from 'node:crypto';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const stored = (page: Page) => page.evaluate(async () => {
  const names = (await caches.keys()).filter(k => k.startsWith('vkb-unleashed/static/'));
  return Promise.all(names.map(async name => (await (await caches.open(name)).keys()).map(r => new URL(r.url).pathname)));
});
async function enable(page: Page) {
  await button(page, 'Offline use').click();
  await button(page, 'Save for offline use').click();
  await expect(page.getByText(/Ready offline/)).toBeVisible({ timeout: 12000 });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

test('offline use is opt-in, supports cold starts and keeps profiles separate from the app cache', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 860 });
  await page.goto('/');
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  await page.evaluate(() => caches.open('different-application').then(() => true));
  await enable(page);
  const [urls] = await stored(page);
  expect(urls).toContain('/index.html');
  expect(urls).toContain('/app.webmanifest');
  expect(urls.some(p => p.includes('Workspace-'))).toBe(true);
  expect(urls.every(u => /^\/(?:assets\/[^/]+\.(js|css|woff2)|index\.html|app\.webmanifest|mark\.svg|icon-\d+\.png|licenses\.txt)$/.test(u))).toBe(true);
  await button(page, 'Check for web updates').click();
  await expect(page.getByText(/No newer web version/)).toBeVisible();
  if (process.env.VKB_SCREENSHOTS) await page.screenshot({ path: 'test-results/offline-390.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.close();
  await context.setOffline(true);
  const next = await context.newPage();
  await next.goto('/?demo&tab=buttons');
  await expect(next.getByLabel('Physical function', { exact: true })).toBeVisible();
  await next.keyboard.press('F1');
  const guide = next.getByRole('dialog', { name: 'Help' });
  await expect(guide.getByRole('heading', { name: 'Button assignments' })).toBeVisible();
  await guide.getByLabel('Search help').fill('Guided calibration');
  await guide.getByLabel('Search help').press('Enter');
  await expect(guide.getByLabel('Jump to section')).toHaveValue('AXES#guided-calibration');
  await button(next, 'Close dialog').click();
  await button(next, 'Save profile').click();
  await next.getByLabel('Profile name').fill('Unplugged');
  await button(next, 'Save to library').click();
  await expect(next.getByText(/Saved “Unplugged”/)).toBeVisible();
  await button(next, 'Close workspace').click();
  await next.goto('/index.html?downloads');
  await expect(next.getByRole('heading', { name: 'Get the desktop app' })).toBeVisible();
  await button(next, 'Close dialog').click();
  await next.getByRole('button', { name: /Controller tester/ }).click();
  await next.getByLabel('Choose input recording').setInputFiles({ name: 'only-here.csv', mimeType: 'text/csv',
    buffer: Buffer.from('time_ms,source,axes,button_levels\n0,Gamepad,0 1,0\n10,Gamepad,0.5 -1,1') });
  await expect(next.getByText('Offline replay')).toBeVisible();
  expect(await stored(next)).toEqual([urls]);
  await context.setOffline(false);
  await next.goto('/');
  await button(next, 'Offline use').click();
  await button(next, 'Remove offline copy').click();
  await button(next, 'Confirm removal').click();
  await expect(next.getByText(/Offline copy removed/)).toBeVisible();
  expect(await next.evaluate(async () => caches.keys())).toEqual(['different-application']);
  await next.reload();
  await next.getByRole('button', { name: /Profile library/ }).click();
  await expect(next.getByText('Unplugged', { exact: true })).toBeVisible();
});

test('a missing asset can be repaired for the next offline visit', async ({ page, context }) => {
  await page.goto('/');
  await enable(page);
  await button(page, 'Close dialog').click();
  await page.evaluate(async () => {
    const cache = await caches.open((await caches.keys())[0]);
    await cache.delete(new URL('licenses.txt', location.href).href);
  });
  await button(page, 'Offline use').click();
  await expect(page.getByText(/Some app files are missing/)).toBeVisible();
  await button(page, 'Repair copy').click();
  await expect(page.getByText(/Ready offline/)).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  expect(await page.evaluate(async () => (await (await fetch('./licenses.txt')).text()).includes('MIT License'))).toBe(true);
  await expect(button(page, 'Try the demo')).toBeVisible();
});

test('a deployment at a subpath is atomic, keeps the current tab on its build and activates on close', async ({ page, context }) => {
  const dir = await mkdtemp(join('dist', 'upgrade-'));
  const path = '/' + basename(dir) + '/';
  try {
    for (const name of ['assets', 'index.html', 'offline-worker.js', 'licenses.txt', 'app.webmanifest', 'icon-192.png', 'icon-512.png', 'mark.svg'])
      await cp(join('dist', name), join(dir, name), { recursive: true });
    const worker = join(dir, 'offline-worker.js');
    const script = await readFile(worker, 'utf8');
    const index = join(dir, 'index.html');
    const html = await readFile(index, 'utf8');
    const deployment = (revision: string, html: string) => script
      .replace(/"revision":"\w+"/, '"revision":"' + revision + '"')
      .replace(/"version":"[^"]+"/, '"version":"9.0.0"')
      .replace(/"index.html","sha256-[^"]+"/, '"index.html","sha256-' + createHash('sha256').update(html).digest('base64') + '"');
    await page.goto(path);
    await enable(page);
    const saved = await stored(page);
    expect(saved.length).toBe(1);
    expect(saved[0].every(url => url.startsWith(path))).toBe(true);
    // Serve a new worker while the new index is still missing.
    const updated = html.replace('>VKB Unleashed</title>', '>Updated preview</title>');
    await writeFile(worker, deployment('badsnapshot', updated));
    await button(page, 'Check for web updates').click();
    await expect(page.getByRole('alert')).toBeVisible({ timeout: 8000 });
    expect(await stored(page)).toEqual(saved);
    await writeFile(index, updated);
    await writeFile(worker, deployment('completed', updated));
    await button(page, 'Check for web updates').click();
    await expect(page.getByText(/A web update is ready · 9.0.0/)).toBeVisible({ timeout: 8000 });
    await expect(page).toHaveTitle('VKB Unleashed');
    expect(await stored(page)).toHaveLength(2);
    const old = await context.newPage();
    await old.goto(path + '?demo&tab=buttons');
    await expect(old).toHaveTitle('VKB Unleashed');
    await expect(old.getByLabel('Physical function', { exact: true })).toBeVisible();
    await page.close();
    const next = await context.newPage();
    await next.goto('/');
    expect(await next.evaluate(async () => (await caches.keys()).length)).toBe(2);
    await old.close();
    await next.waitForFunction(async () => (await caches.keys()).length === 1);
    await context.setOffline(true);
    await next.goto(path);
    await expect(next).toHaveTitle('Updated preview');
    await expect(button(next, 'Try the demo')).toBeVisible();
  } finally { await rm(dir, { recursive: true, force: true }); }
});
