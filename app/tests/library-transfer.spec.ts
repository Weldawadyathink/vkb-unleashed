import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function save(page: Page, name: string, description: string) {
  await button(page, 'Save profile').click();
  await page.getByLabel('Profile name').fill(name);
  await page.getByLabel('Notes', { exact: true }).fill(description);
  await button(page, 'Save to library').click();
  await expect(page.getByText('Saved “' + name + '”', { exact: false })).toBeVisible();
}
async function transfer(page: Page) {
  await page.getByRole('button', { name: /Profile library/ }).click();
  await button(page, 'Transfer library').click();
}

test('move profiles and macro banks between isolated libraries and keep trusted copies separate', async ({ page, browser, baseURL }) => {
  await page.goto('/?demo');
  await save(page, 'Flight', 'Aircraft A');
  await save(page, 'Race', 'Vehicle B');
  await button(page, 'Close workspace').click();
  await page.getByRole('button', { name: /Macro editor/ }).click();
  await page.getByLabel('Step action', { exact: true }).selectOption('button');
  await page.getByLabel('Joystick button', { exact: true }).fill('34');
  await button(page, 'Save bank').click();
  await page.getByLabel('Bank name').fill('Gear');
  await button(page, 'Save to library').click();
  await expect(page.getByText(/Saved “Gear”/)).toBeVisible();
  await button(page, 'Back to home').click();
  await transfer(page);
  await expect(page.getByText('3 of 3 selected · 3 matching')).toBeVisible();
  await page.getByLabel('Filter transfer items').fill('Vehicle');
  await button(page, 'Deselect matching').click();
  await page.getByLabel('Filter transfer items').fill('');
  await expect(page.getByText('2 of 3 selected · 3 matching')).toBeVisible();
  const event = page.waitForEvent('download');
  await button(page, 'Export library ZIP').click();
  const file = await event;
  const buffer = await readFile(await file.path());
  expect(file.suggestedFilename()).toMatch(/^vkb-library-.*\.zip$/);
  const contents = unzipSync(buffer);
  const meta = JSON.parse(new TextDecoder().decode(contents['library.json']));
  expect(meta.items.map((p: any) => p.name).sort()).toEqual(['Flight', 'Gear']);
  expect(meta.items.every((p: any) => !p.verified && !p.unit)).toBe(true);

  const destination = await browser.newPage({ baseURL, viewport: { width: 390, height: 920 } });
  try {
    await destination.goto('/?demo');
    await save(destination, 'Flight', 'Existing local entry');
    await button(destination, 'Open navigation').click();
    await button(destination, 'Close workspace').click();
    await transfer(destination);
    const dest = (name: string) => button(destination, name);
    const upload = (data: Buffer) => destination.getByLabel('Choose library ZIP')
      .setInputFiles({ name: 'library.zip', mimeType: 'application/zip', buffer: data });
    await dest('Import').click();
    await upload(Buffer.alloc(555));
    await expect(destination.getByRole('alert')).toContainText(/unmodified|manifest/);
    await expect(dest('Import selected copies')).toHaveCount(0);
    await upload(buffer);
    await expect(destination.getByText('2 of 2 selected · 2 matching')).toBeVisible();
    const dialog = destination.getByRole('dialog');
    if (process.env.VKB_SCREENSHOTS) await destination.screenshot({ path: 'test-results/library-transfer.png' });
    expect(await dialog.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(await dialog.evaluate(el => el.clientWidth));
    await dest('Import selected copies').click();
    await expect(dialog).toContainText('Added 2 · Renamed 1 · Skipped 0');
    await expect(dialog).toContainText('Flight (2)');
    await expect(dialog).toContainText('Existing local entry');
    await expect(dialog).toContainText('Aircraft A');
    await expect(dialog).not.toContainText('Race');
    await dest('Transfer library').click();
    await dest('Import').click();
    await upload(buffer);
    await dest('Import selected copies').click();
    await expect(dialog).toContainText('Added 0 · Renamed 0 · Skipped 2');
    await dest('Close dialog').click();
    await destination.getByRole('button', { name: /Macro editor/ }).click();
    await dest('Macro files').click();
    await expect(destination.getByRole('dialog')).toContainText('Gear');
  } finally { await destination.close(); }
});
