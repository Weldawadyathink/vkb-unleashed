import { expect, test } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

test('home excludes the editor, USB sessions, recovery codec and alternate artwork', async ({ page }) => {
  const files: string[] = [];
  page.on('request', r => { if (r.resourceType() === 'script') files.push(r.url()); });
  await page.goto('/');
  await expect(page.locator('.stickart .lines')).toHaveCount(1);
  expect(files.every(p => !/Workspace-|session-|backup-|\.paths-/.test(p))).toBe(true);
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page.getByRole('button', { name: 'List', exact: true })).toBeVisible();
  expect(files.filter(p => /Workspace-/.test(p))).toHaveLength(1);
  expect(files.filter(p => /\.paths-/.test(p))).toHaveLength(0);
});

for (const [name, length] of [['standard-left', 35989], ['omni-left', 42382], ['omni-right', 46261]] as const)
  test('only the chosen controller variant is loaded • ' + name, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 990 });
    const loaded: string[] = [];
    page.on('request', r => { if (/\.paths-.*\.js/.test(r.url())) loaded.push(r.url()); });
    await page.goto('/?demo&look=' + name);
    await expect(page.getByRole('button', { name: 'List', exact: true })).toBeVisible();
    await expect(page.locator('.stickart .lines').first()).toBeAttached();
    const path = await page.locator('.stickart .lines').first().getAttribute('d');
    expect(path?.length).toBeGreaterThan(length - 120);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toContain(name + '.paths-');
  });

test('a failed editor request does not leave the selected USB device open', async ({ page }) => {
  await virtualUsb(page);
  await page.route('**/Workspace-*.js', r => r.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Connect controller', exact: true }).click();
  await expect(page.getByText(/editor could not load/)).toBeVisible();
  expect(await invoke(page, 'state')).toMatchObject({ open: false, writes: 0, commands: [] });
  await expect(page.getByRole('button', { name: 'Connect controller', exact: true })).toBeEnabled();
});

test('a failed standalone tool offers a route back to the start screen', async ({ page }) => {
  await page.route('**/Tester-*.js', r => r.abort());
  await page.goto('/');
  await page.getByRole('button', { name: /Controller tester/ }).click();
  await page.getByRole('button', { name: 'Return home' }).click();
  await expect(page.getByRole('button', { name: 'Connect controller', exact: true })).toBeVisible();
});
