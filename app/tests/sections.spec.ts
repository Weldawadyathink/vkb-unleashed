import { test, expect } from '@playwright/test';
import { virtualUsb, invoke } from './usbFixture';

for (const width of [1440, 390]) test('write one section and keep pending edits at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 902 });
  const realPath = width > 1000;
  if (realPath) await virtualUsb(page);
  await page.goto('/?tab=axes' + (realPath ? '' : '&demo'));
  const get = (name: string) => page.getByRole('button', { name, exact: true });
  if (realPath) await get('Connect controller').click();
  await page.getByLabel('Anti-deadzone (%)', { exact: true }).fill('4.5');
  await get('Response curves').click();
  await page.getByLabel('Gain at 50%', { exact: true }).fill('64');
  const review = page.locator('header.workspace-bar').getByRole('button', { name: /^Review/ });
  const dialog = page.getByRole('dialog', { name: 'Review changes' });
  const apply = get(realPath ? 'Write to controller' : 'Write to demo');
  await review.click();
  await dialog.getByText('Choose sections').click();
  await get('Clear selection').click();
  await expect(apply).toBeDisabled();
  await dialog.getByLabel('Response curves').check();
  await dialog.getByLabel(/firmware mask 0x05/).check();
  await expect(dialog.getByText('Logical axes 0–7', { exact: false })).toHaveCount(0);
  if (realPath) {
    await expect(apply).toBeDisabled();
    await dialog.getByLabel(/I reviewed/).check();
    await dialog.getByLabel('Logical axes').check();
    await expect(dialog.getByLabel(/firmware mask/)).not.toBeChecked();
    await dialog.getByLabel('Logical axes').uncheck();
    await expect(apply).toBeDisabled();
    await expect(dialog.getByLabel(/I reviewed/)).not.toBeChecked();
    await dialog.getByLabel(/firmware mask 0x05/).check();
    await dialog.getByLabel(/I reviewed/).check();
  }
  await page.screenshot({ path: 'test-results/sections-' + width + '.png' });
  expect(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
  if (realPath) await invoke(page, 'staleSelector');
  const spare = realPath && await invoke(page, 'spare');
  await apply.click();
  await expect(page.getByText(/Selected settings verified/)).toBeVisible({ timeout: 9000 });
  if (realPath) {
    expect(await invoke(page, 'state')).toMatchObject({ writes: 1, commands: [
      { name: 'profile', arg: 0 }, { name: 'profile', arg: 0 }, { name: 'sections', arg: 5 },
      { name: 'profile', arg: 0 },
    ] });
    expect(await invoke(page, 'spare')).toEqual(spare);
    expect(await invoke(page, 'active')).toMatchObject({ selector: 0, reported: 0 });
  }
  await review.click();
  await dialog.getByText('Choose sections').click();
  await expect(dialog.getByLabel('Response curves')).toHaveCount(0);
  await expect(dialog.getByLabel('Logical axes')).toBeChecked();
  await get('Check now').click();
  await expect(page.getByText('The controller matches the last read.')).toBeVisible();
  await get('Discard changes').click();
  await expect(page.getByLabel('Gain at 50%', { exact: true })).toHaveValue('64');
});
