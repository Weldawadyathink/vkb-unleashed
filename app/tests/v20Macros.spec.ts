import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { invoke, virtualUsb } from './usbFixture';

const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true });
const state = (p: Page) => invoke(p, 'v20Status');

async function open(p: Page, single = false) {
  await virtualUsb(p);
  await p.goto('/');
  await invoke(p, 'v20', single);
  await p.getByRole('button', { name: /USB format/ }).click();
  await p.getByRole('button', { name: /V20/ }).click();
  await btn(p, 'Choose controller').click();
  await btn(p, 'Check generation').click();
  await btn(p, 'Read V20 records').click();
  await btn(p, 'Macros').click();
  await expect(btn(p, 'Review macro write')).toBeDisabled();
  await btn(p, 'Read macros').click();
  await btn(p, 'Read into editor').click();
  await expect(p.getByText('Matches controller')).toBeVisible();
}
async function add(p: Page) {
  await field(p, 'Enable macros').check();
  await field(p, 'Step action').selectOption('button');
  await field(p, 'Joystick button').fill('18');
  await field(p, 'Joystick button').press('Enter');
  await expect(p.locator('.macro-preview')).toContainText('Button 18');
}
async function review(p: Page) {
  await btn(p, 'Review macro write').click();
  await expect(p.getByRole('dialog')).toContainText('V20 shares this bank');
  const changes = p.getByRole('table', { name: 'Changed settings' });
  await expect(changes).toContainText('Button 18');
  await expect(changes).toContainText('Enabled');
  await expect(btn(p, 'Write macro bank')).toBeDisabled();
  await p.getByLabel(/I have reviewed all actions/).check();
  await btn(p, 'Write macro bank').click();
}

for (const width of [1400, 390]) test('V20 macros link to logical lines with separate offline saves and history at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 930 });
  await page.goto('/?demo=v20');
  const tap = (s: string) => btn(page, s).click();
  await tap('Device');
  await page.getByLabel('Extended keys F13–F24').check();
  await page.getByRole('group', { name: 'V20 tools' }).getByRole('button', { name: 'Buttons' }).click();
  await field(page, 'Line').fill('128');
  await field(page, 'Output').selectOption('key');
  await tap('Capture shortcut');
  await page.keyboard.press('Control+Shift+KeyP');
  await tap('Use shortcut');
  await expect(field(page, 'Key')).toHaveValue('19');
  await field(page, 'Key').selectOption('115');
  await tap('Macros');
  await expect(btn(page, 'Read macros')).toHaveCount(0);
  await btn(page, 'Macro 118').click();
  await add(page);
  await tap('Assign to line…');
  await field(page, 'Logical button line').selectOption('127');
  await expect(page.getByRole('dialog')).toContainText('F24');
  await tap('Assign in profile');
  await expect(field(page, 'Line')).toHaveValue('128');
  await expect(field(page, 'Macro number')).toHaveValue('118');
  await tap('Open macro 118');
  await expect(btn(page, 'Line 128')).toBeVisible();
  await tap('Undo');
  await expect(field(page, 'Joystick button')).toHaveValue('1');
  await tap('Redo');
  await expect(field(page, 'Joystick button')).toHaveValue('18');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.screenshot({ path: 'test-results/ng-macros-' + width + '.png', fullPage: true });
  await tap('Back to home');
  await expect(page.getByRole('dialog')).toContainText('Save the macro bank separately');
  await tap('Save macros');
  await field(page, 'Bank name').fill('Glide');
  const download = page.waitForEvent('download');
  await tap('Export .mcr');
  const data = await readFile(await (await download).path());
  expect(data.length).toBe(1024);
  expect(data[117 * 8]).toBe(0x91);
  await page.getByRole('dialog').getByRole('button', { name: 'Save to library' }).click();
  await tap('Line 128');
  await tap('Undo');
  await expect(field(page, 'Key')).toHaveValue('115');
  await tap('Back to home');
  await expect(btn(page, 'Save macros')).toHaveCount(0);
  await expect(btn(page, 'Discard and close')).toBeVisible();
});

test('V20 transfers a verified macro bank independently of profile drafts and keeps a recovery copy', async ({ page }) => {
  test.setTimeout(45000);
  await open(page);
  expect(await state(page)).toMatchObject({ bankReads: 2, bankWrites: 0, transfers: [], open: false });
  await add(page);
  await btn(page, 'Assign to line…').click();
  await btn(page, 'Assign in profile').click();
  await btn(page, 'Macros').click();
  await review(page);
  await expect(page.getByText(/Macro bank written and verified/)).toBeVisible({ timeout: 15000 });
  await expect(btn(page, 'Review macro write')).toBeDisabled();
  await expect(btn(page, 'Review write')).toBeEnabled();
  expect(await state(page)).toMatchObject({ bankReads: 5, bankWrites: 1, transfers: [], restarts: 0, open: false });
  await btn(page, 'Macro files').click();
  await expect(page.getByRole('dialog')).toContainText('Before V20 macro write');
  await btn(page, 'Close dialog').click();
  await btn(page, 'Clear row').click();
  await btn(page, 'Read macros again').click();
  await btn(page, 'Read and keep draft').click();
  await expect(page.getByText(/Draft differs from controller/)).toBeVisible();
  await btn(page, 'Undo').click();
  await expect(page.getByText('Matches controller')).toBeVisible();
  await btn(page, 'Line 1').click();
  await expect(field(page, 'Macro number')).toHaveValue('1');
});

for (const issue of ['v20BankDrift', 'v20BankMismatch'] as const) test('V20 macro transfer preserves the draft on ' + issue, async ({ page }) => {
  test.setTimeout(35000);
  await open(page, true);
  await add(page);
  await invoke(page, issue);
  await review(page);
  const sent = issue === 'v20BankMismatch';
  await expect(page.getByText(sent ? /Unverified macro write/ : /Macros changed on/)).toBeVisible({ timeout: 10000 });
  await expect(field(page, 'Joystick button')).toHaveValue('18');
  expect(await state(page)).toMatchObject({ bankWrites: +sent, transfers: [], restarts: 0, open: false });
  if (sent) await expect(btn(page, 'Restart controller')).toHaveCount(0);
  else await expect(btn(page, 'Review macro write')).toBeDisabled();
});
