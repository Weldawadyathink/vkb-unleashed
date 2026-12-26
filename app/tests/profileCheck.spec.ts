import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { cfgEncrypt, loadBlockFile } from '../src/core/block';
import { physicalEntry } from '../src/core/schema';
import { ngLayer, ngOutput } from '../src/core/v20';
import { ngLightAt } from '../src/core/v20Lighting';
import { brakeProfile } from './brakeFixture';
import { ngExample } from './v20Peer';

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true });
const dialog = (p: Page) => p.getByRole('dialog', { name: 'Profile check' });
async function choose(page: Page, name: string, data: Uint8Array) {
  await page.goto('/');
  await field(page, 'Choose profile file').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(data) });
}

for (const width of [1440, 390]) test('inspect a stored value and filter out existing findings at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 960 });
  const original = loadBlockFile(new Uint8Array(await brakeProfile()));
  original.set([0x2e, 0xe8], physicalEntry(33));
  original[11] &= ~12;
  await choose(page, 'Private profile.cfg', cfgEncrypt(original));
  const report = async () => {
    if (width < 720) await button(page, 'Open navigation').click();
    await button(page, 'Device report').click();
    await button(page, 'Check profile').click();
  };
  await report();
  await expect(dialog(page)).toContainText('Short press · 3');
  await expect(dialog(page)).toContainText('Original');
  await expect(dialog(page).getByText(/Only new/)).toHaveCount(0);
  await expect.poll(() => dialog(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/check-' + width + '.png' });
  await button(page, 'Inspect Physical 34').click();
  await expect(field(page, 'Line number')).toHaveValue('34');
  await expect(field(page, 'Short press')).toHaveValue('3');
  await field(page, 'Logical output').selectOption('key');
  await report();
  await expect(dialog(page)).toContainText('Draft');
  await expect(dialog(page)).toContainText('Existing');
  await dialog(page).getByLabel('Only new').check();
  await expect(dialog(page)).not.toContainText('Short press');
  await expect(dialog(page)).toContainText('Keyboard shortcuts');
  await field(page, 'Find in results').fill('does not match');
  await expect(dialog(page)).toContainText('No matching findings');
  await expect(button(page, 'Export filtered JSON')).toBeDisabled();
  await field(page, 'Find in results').fill('keyboard');
  const wait = page.waitForEvent('download');
  await button(page, 'Export filtered JSON').click();
  const text = await readFile(await (await wait).path(), 'utf8');
  expect(text).not.toContain('Private profile');
  expect(JSON.parse(text)).toMatchObject({ draft: true, findings: [{ kind: 'conflict', added: true }] });
  await page.keyboard.press('Escape');
  await expect(button(page, 'Check profile')).toBeFocused();
  await field(page, 'Show original').check();
  await button(page, 'Check profile').click();
  await expect(dialog(page)).not.toContainText('Keyboard shortcuts');
  await expect(dialog(page)).toContainText('Short press · 3');
});

test('V20 limits the results list and links a virtual line and a profile light to their editors', async ({ page }) => {
  const b = ngExample();
  for (let i = 0; i < 45; i++) b.set([255, 254], ngOutput(i));
  b[ngLayer(20)] = 0x3f;
  b.set([2, 0, 4, 0x3e, 9, 11], ngLightAt(b, 'profile', 19));
  await choose(page, 'v20.bin', b);
  const report = async () => {
    await button(page, 'Report').click();
    await button(page, 'Check profile').click();
  };
  await report();
  await expect(dialog(page).getByRole('listitem')).toHaveCount(25);
  await button(page, 'Show more findings').click();
  await expect(button(page, 'Inspect Profile rule 20')).toBeVisible();
  await button(page, 'Inspect Virtual 21').click();
  await expect(page.getByRole('heading', { name: 'Virtual line 21' })).toBeVisible();
  await report();
  await field(page, 'Find in results').fill('profile rule');
  await button(page, 'Inspect Profile rule 20').click();
  await expect(button(page, 'Rule 20')).toHaveAttribute('aria-pressed', 'true');
  await expect(field(page, 'Trigger').locator('option:checked')).toContainText('Stored value 30');
});

test('empty result describes the scope and returns focus', async ({ page }) => {
  await page.goto('/?demo&tab=report');
  await button(page, 'Check profile').click();
  await expect(dialog(page)).toContainText('No issues found in the settings checked.');
  await expect(button(page, 'Export filtered JSON')).toHaveCount(0);
  await button(page, 'Done').click();
  await expect(button(page, 'Check profile')).toBeFocused();
});
