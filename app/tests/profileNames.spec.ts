import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
async function edit(page: Page) {
  await page.goto('/?demo&tab=device');
  await button(page, 'Profile names').click();
  await field(page, 'Name for ID').fill('42');
}
const load = (page: Page, source: string | Buffer) => field(page, 'Choose profile name INI').setInputFiles({
  name: 'zconfig.ini', mimeType: 'text/plain', buffer: Buffer.from(source),
});

for (const width of [1440, 390]) test('map profile IDs locally and edit only the ID in a draft · ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 880 });
  await edit(page);
  const modal = page.getByRole('dialog', { name: 'Profile names' });
  const click = (name: string) => button(page, name).click();
  const name = field(page, 'Local profile name');
  const id = field(page, 'User profile ID');
  const original = await id.inputValue();
  await name.fill('First');
  await click('Save name');
  await expect(modal).toContainText('Saved the local name for ID 42');
  const data = '[User]\r\nProfile 42=Trainer\r\nProfile 255=Пилот\r\nAutoStart=1\r\n[Common]\r\nProfile 6=Private';
  await load(page, data);
  await expect(modal).toContainText('1 new · 1 conflicting · 0 unchanged');
  await expect(modal).toContainText('Keeping · First');
  await expect(modal).not.toContainText('Private');
  await page.screenshot({ path: 'test-results/names-import-' + width + '.png' });
  await click('Import names');
  await expect(name).toHaveValue('First');
  await load(page, data);
  await expect(button(page, 'Import names')).toBeDisabled();
  await field(page, 'Replace conflicting local names').check();
  await click('Import names');
  await expect(name).toHaveValue('Trainer');
  await field(page, 'Find saved names').fill('т');
  await expect(button(page, 'ID 255 Пилот')).toBeVisible();
  await field(page, 'Find saved names').clear();
  await page.screenshot({ path: 'test-results/names-edit-' + width + '.png' });
  expect(await modal.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  const file = page.waitForEvent('download');
  await click('Export VKB-ProfileID.ini');
  const download = await file;
  expect(download.suggestedFilename()).toBe('VKB-ProfileID.ini');
  const exported = await readFile(await download.path());
  expect(exported.toString('utf16le')).toBe('\ufeff[ProfileNames]\r\nProfile 42=Trainer\r\nProfile 255=Пилот\r\n');
  await click('Done');
  await expect(id).toHaveValue(original);
  await expect(button(page, 'Undo')).toBeDisabled();
  await click('Profile names');
  await click('ID 42 Trainer');
  await click('Use ID 42 in draft');
  await expect(id).toHaveValue('42');
  await expect(page.getByText('ID 42 · Trainer')).toBeVisible();
  await click('Undo');
  await expect(id).toHaveValue(original);
  await click('Redo');
  await click('Save profile');
  await click('Use ID 42 name · Trainer');
  await expect(field(page, 'Profile name')).toHaveValue('Trainer');
  await page.keyboard.press('Escape');
  await page.reload();
  await click('Profile names');
  await click('ID 42 Trainer');
  await click('Remove name');
  await expect(name).toHaveValue('');
  await load(page, exported);
  await expect(modal).toContainText('1 new · 0 conflicting · 1 unchanged');
  await click('Cancel');
  await expect(button(page, 'ID 42 Trainer')).toHaveCount(0);
});

test('older encodings need a visible choice and a stale window cannot overwrite a changed label', async ({ page, context }) => {
  await edit(page);
  await load(page, Buffer.concat([Buffer.from('[User]\nProfile 42='), Buffer.from([0xd0, 0xf3, 0xe4])]));
  await expect(page.getByText(/Choose the text encoding/)).toBeVisible();
  await field(page, 'File encoding').selectOption('windows-1251');
  await button(page, 'Import names').click();
  await expect(field(page, 'Local profile name')).toHaveValue('Руд');
  const other = await context.newPage();
  await edit(other);
  await field(other, 'Local profile name').fill('Stale');
  await field(page, 'Local profile name').fill('Later');
  await button(page, 'Save name').click();
  await expect(button(other, 'Reload name')).toBeVisible();
  await expect(button(other, 'Save name')).toBeDisabled();
  await button(other, 'Reload name').click();
  await expect(field(other, 'Local profile name')).toHaveValue('Later');
  await other.close();
});

test('match USB slot IDs to local names without dropping the device description or sending commands', async ({ page }) => {
  await virtualUsb(page);
  await edit(page);
  await field(page, 'Local profile name').fill('Training');
  await button(page, 'Save name').click();
  await expect(page.getByText('Saved the local name for ID 42.')).toBeVisible();
  await page.goto('/?tab=diagnostics');
  await page.evaluate(() => (window as any).stringTest.mode('profileNames'));
  await button(page, 'Connect controller').click();
  await expect(page.locator('.connection')).toHaveText('Connected');
  const before = await invoke(page, 'features');
  await button(page, 'Read device info').click();
  await expect(page.getByText('ID 42 · Training · Cruise', { exact: true })).toBeVisible();
  await expect(button(page, 'Switch to slot 0')).toContainText('ID 42 · Training · Cruise');
  expect(await invoke(page, 'features')).toBe(before);
  expect(await invoke(page, 'state')).toMatchObject({ commands: [], writes: 0 });
});
