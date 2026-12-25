import { expect, test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { invoke, virtualUsb } from './usbFixture';

async function saveDefinition(page: Page) {
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save .joystick.json' }).click();
  const result = await file;
  expect(result.suggestedFilename()).toMatch(/\.joystick\.json$/);
  const raw = await readFile(await result.path(), 'utf8');
  await writeFile(test.info().outputPath(result.suggestedFilename()), raw);
  return JSON.parse(raw);
}

for (const width of [1280, 390]) test('customizes controller definitions without changing the profile at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 890 });
  await page.goto('/?demo&tab=report');
  const dialog = page.getByRole('dialog', { name: 'MobiFlight definition' });
  const tab = (name: string) => dialog.getByRole('button', { name, exact: true });
  await page.getByRole('button', { name: 'MobiFlight definition' }).click();
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: 'test-results/mf-' + width + '.png' });
  expect(await dialog.evaluate(e => e.scrollWidth - e.clientWidth)).toBe(0);
  await expect(dialog.getByLabel('Product ID (hex)')).toHaveValue('0200');
  await dialog.getByLabel('Product ID (hex)').fill('123Z');
  await expect(tab('Save .joystick.json')).toBeDisabled();
  await dialog.getByLabel('Product ID (hex)').fill('0200');
  await dialog.getByLabel('Find label or button').fill('Trigger');
  const input = dialog.getByLabel('Button 1 label', { exact: true });
  await input.fill('');
  await input.pressSequentially('Hold "brake"');
  await tab('Axes').click();
  await dialog.getByLabel('Usage 53 label').fill('Twist');
  await tab('Encoders').click();
  await dialog.getByRole('checkbox', { name: 'Channel' }).check();
  await dialog.getByLabel('Decrease 1').fill('Decrease trim');
  await tab('LEDs').click();
  await tab('Add LED').click();
  await dialog.getByLabel('LED number 4').fill('10');
  await expect(tab('Save .joystick.json')).toBeDisabled();
  await dialog.getByLabel('LED number 4').fill('44');
  await dialog.getByLabel('LED label 4').fill('Custom lamp');
  await dialog.getByLabel('LED type 4').selectOption('Green / red');
  expect(await dialog.evaluate(e => e.scrollWidth - e.clientWidth)).toBe(0);
  const file = await saveDefinition(page);
  expect(file.Inputs[0]).toEqual({ Type: 'Button', Id: 1, Label: 'Hold "brake"' });
  expect(file.Inputs).toContainEqual({ Type: 'Axis', Id: 53, Label: 'Twist' });
  expect(file.Inputs).toContainEqual({ Type: 'Button', Id: 1000, Label: 'Decrease trim' });
  expect(file.Outputs).toContainEqual({ Id: 'Custom.lamp.Red', Label: 'Custom lamp - Red', Bit: 1, Byte: 44 });
  await tab('Close dialog').click();
  await expect(page.getByText(/Editor draft/)).toHaveCount(0);
});

test('matches live encoder channels in both directions, including rollover, without a USB write', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/?tab=report');
  await page.getByRole('button', { name: 'Connect controller' }).click();
  await page.getByRole('button', { name: 'MobiFlight definition' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Encoders' }).click();
  await invoke(page, 'encoder', false);
  await expect(page.getByText(/2 encoder channels detected/)).toBeVisible();
  await invoke(page, 'encoder', true);
  await expect(page.getByText('Channel 1 increased to 0')).toBeVisible();
  await invoke(page, 'encoder', false);
  await expect(page.getByText('Channel 1 decreased to 65535')).toBeVisible();
  expect((await saveDefinition(page)).ProductId).toBe('0x0200');
  expect((await invoke(page, 'state')).writes).toBe(0);
});
