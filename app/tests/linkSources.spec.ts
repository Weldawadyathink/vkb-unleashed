import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
async function nav(page: Page, name: string) {
  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible()) await click(page, 'Open navigation');
  await click(page, name);
}
async function pick(page: Page, name: RegExp) {
  await nav(page, 'Switch controller');
  await page.getByRole('region', { name: 'Open workspaces' }).getByRole('button', { name }).click();
}
async function controllers(page: Page) {
  await virtualUsb(page);
  await page.goto('/?tab=zlink');
  await invoke(page, 'busSetup');
  await invoke(page, 'other');
  await click(page, 'Connect controller');
  await expect(page.locator('.device-card b')).toHaveText(/Gladiator EVO L/);
  await nav(page, 'Switch controller');
  await click(page, 'Open another');
  await click(page, 'Connect controller');
  await expect(page.locator('.device-card b')).toHaveText(/Gladiator EVO R/);
}

for (const width of [1360, 390]) test('borrow Z-Link source without reopening it, keep its USB handle and redo history · ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 920 });
  await controllers(page);
  const use = page.getByRole('button', { name: /Use #1 · Gladiator EVO L/ });
  await expect(use).toBeVisible();
  await pick(page, /Gladiator EVO L/);
  await nav(page, 'Axes');
  const axis = page.getByLabel('Anti-deadzone (%)', { exact: true });
  await axis.fill('4.5');
  await pick(page, /Gladiator EVO R/);
  await expect(use).toBeDisabled();
  await expect(page.getByText(/discard the source profile changes/)).toBeVisible();
  await pick(page, /Gladiator EVO L/);
  await click(page, 'Undo');
  await pick(page, /Gladiator EVO R/);
  const before = await invoke(page, 'features');
  await use.click();
  await expect(page.getByText(/Workspace #1 stays open/)).toBeVisible();
  expect(await invoke(page, 'features')).toBe(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.getByLabel(/I have checked both profiles/).check();
  await click(page, 'Start Z-Link');
  await expect(page.getByRole('button', { name: 'Stop Z-Link' })).toBeVisible();
  await invoke(page, 'busShift', 0x4102);
  await expect.poll(async () => (await invoke(page, 'busState')).shifts).toBe(0x4102);
  await click(page, 'Stop Z-Link');
  await click(page, 'Release source');
  expect(await invoke(page, 'busState')).toMatchObject({ open: true, shifts: 0, writes: 0 });
  await invoke(page, 'other');
  await click(page, 'Choose source device');
  await expect(page.getByText(/Workspace #1 stays open/)).toBeVisible();
  await pick(page, /Gladiator EVO L/);
  await click(page, 'Redo');
  await expect(axis).toHaveValue('4.5');
  expect((await invoke(page, 'state')).sourceOpen).toBe(true);
});

test('T-Link can use a source workspace and releases it after a physical profile switch', async ({ page }) => {
  await controllers(page);
  await nav(page, 'T-Link');
  await page.getByLabel('Brake source').selectOption('vkb');
  await page.getByRole('button', { name: /Use #1 · Gladiator EVO L/ }).click();
  await page.getByLabel(/My target supports T-Link/).check();
  await click(page, 'Start link');
  await expect(page.getByRole('button', { name: 'Stop link' })).toBeVisible();
  await invoke(page, 'press', true);
  await expect.poll(async () => (await invoke(page, 'state')).link[1]).toBe(1);
  await invoke(page, 'busSlot', true);
  await expect(page.getByRole('dialog')).toContainText('Source reported slot 2');
  await click(page, 'Close');
  await click(page, 'Release source');
  expect(await invoke(page, 'state')).toMatchObject({ sourceOpen: true, link: Array(16).fill(0) });
  await pick(page, /Gladiator EVO L/);
  await expect(page.locator('.connection')).toHaveText('Connected');
});
