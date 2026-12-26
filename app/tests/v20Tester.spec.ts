import { expect, test, type Page } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

async function opened(page: Page, width: number) {
  await page.setViewportSize({ width, height: 926 });
  await virtualUsb(page);
  await page.goto('/');
  await invoke(page, 'v20');
  await page.getByRole('button', { name: /USB format/ }).click();
  await page.getByRole('button', { name: /V20/ }).click();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Choose controller').click();
  await button('Check generation').click();
  await button('Read V20 records').click();
  await page.getByLabel('Anti-deadzone (%)').fill('4.8');
  return button;
}

for (const width of [1440, 390]) test('V20 tester uses only input reports and preserves draft at ' + width, async ({ page }) => {
  const button = await opened(page, width);
  const count = await invoke(page, 'features');
  await button('Test inputs').click();
  const dialog = page.getByRole('dialog', { name: 'Test controller inputs' });
  const fit = async () => expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(dialog.getByRole('meter', { name: 'X', exact: true })).toHaveAttribute('aria-valuenow', '2048');
  await invoke(page, 'trigger', true);
  await expect(button('Button 1')).toHaveAttribute('aria-pressed', 'true');
  await invoke(page, 'trigger', false);
  await dialog.evaluate(el => el.scrollTop = 0);
  await page.screenshot({ path: 'test-results/v20-tester-' + width + '.png' });
  await fit();
  await button('Axis plots').click();
  await expect(dialog.getByRole('img', { name: 'Input history' })).toBeVisible();
  await fit();
  await button('USB reports').click();
  await expect(dialog.getByRole('table')).toContainText('0x59');
  await fit();
  await button('Timing').click();
  await expect(dialog.getByText('Jitter', { exact: true })).toBeVisible();
  await fit();
  await button('Return to draft').click();
  await expect(dialog).toHaveCount(0);
  expect(await invoke(page, 'features')).toBe(count);
  expect(await invoke(page, 'v20Status')).toMatchObject({ open: false, transfers: [], commands: [] });
  await expect(page.getByLabel('Anti-deadzone (%)')).toHaveValue('4.8');
  await button('Review write').click();
  await expect(page.getByRole('dialog')).toContainText('Profile 0');
  await button('Cancel').click();
  await button('Undo').click();
  await expect(page.getByLabel('Anti-deadzone (%)')).toHaveValue('0');
});

test('temporary unplug during V20 capture keeps the recording and prevents another write', async ({ page }) => {
  const button = await opened(page, 1350);
  await button('Test inputs').click();
  await button('Capture').click();
  await invoke(page, 'trigger', true);
  await expect(button('Button 1')).toHaveAttribute('aria-pressed', 'true');
  await invoke(page, 'disconnect');
  await expect(page.locator('dialog .connection')).toHaveText('Disconnected');
  page.once('dialog', d => d.dismiss());
  await button('Return to draft').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const file = page.waitForEvent('download');
  await button('Save replay').click();
  expect((await file).suggestedFilename()).toBe('controller-input.vkbtest');
  page.once('dialog', d => d.accept());
  await button('Return to draft').click();
  await expect(page.getByLabel('Anti-deadzone (%)')).toHaveValue('4.8');
  await expect(button('Review write')).toHaveCount(0);
  expect(await invoke(page, 'v20Status')).toMatchObject({ open: false, transfers: [], commands: [] });
});

test('a tester chunk unavailable after deployment cannot discard unsaved V20 edits', async ({ page }) => {
  const button = await opened(page, 1210);
  await page.route('**/assets/Tester-*.js', route => route.abort());
  await button('Test inputs').click();
  await expect(page.getByText(/Your settings are still in the workspace/)).toBeVisible();
  await expect(page.getByLabel('Anti-deadzone (%)')).toHaveValue('4.8');
  await button('Undo').click();
  await expect(page.getByLabel('Anti-deadzone (%)')).toHaveValue('0');
  expect(await invoke(page, 'v20Status')).toMatchObject({ open: false, transfers: [], commands: [] });
});
