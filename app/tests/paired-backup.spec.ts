import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { readLibraryZip } from '../src/core/libraryTransfer';
import { identifyPair } from '../src/core/gladiatorPair';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const modal = (page: Page) => page.getByRole('dialog', { name: 'Back up both sticks' });

for (const width of [1440, 390]) test('back up and reopen both hands with alternate profiles and macro banks · ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 920 });
  await page.goto('/?demo=dual');
  const on = (name: string) => button(page, name);
  await on('Back up both sticks').click();
  const dialog = modal(page);
  await expect(dialog).toBeVisible();
  const run = on('Read and verify both');
  await expect(run).toBeDisabled();
  await dialog.getByLabel(/Include only the primary/).check();
  await expect(run).toBeEnabled();
  await on('Read left inventory').click();
  await expect(run).toBeDisabled();
  await expect(dialog).toContainText('Reported slots · 0, 2');
  await on('Read right inventory').click();
  await expect(run).toBeEnabled();
  await expect(dialog.getByLabel(/Include only the primary/)).toHaveCount(0);
  const macros = dialog.getByLabel(/Include macro banks/);
  await expect(macros).not.toBeChecked();
  await macros.check();
  await page.screenshot({ path: 'test-results/pair-archive-' + width + '.png' });
  expect(await dialog.evaluate(d => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
  await run.click();
  await expect(dialog).toContainText('Verified 6 copies');
  const pending = page.waitForEvent('download');
  await on('Save library ZIP').click();
  const zip = await pending;
  expect(zip.suggestedFilename()).toMatch(/^demo-gladiator-pair-backup-.*[.]zip$/);
  const buffer = await readFile(await zip.path());
  const { items } = await readLibraryZip(new Blob([buffer]));
  expect(items).toHaveLength(6);
  expect(items.every(i => i.backup)).toBe(true);
  expect(items.filter(i => i.type === 'macro')).toHaveLength(2);
  expect(identifyPair(items.filter(i => i.name.endsWith('Slot 0')))).toBeDefined();
  await on('Done').click();
  await expect(on('Back up both sticks')).toBeFocused();
  await on('Workspaces').click();
  await page.getByLabel('Choose profile file').setInputFiles({ name: zip.suggestedFilename(), mimeType: 'application/zip', buffer });
  await expect(page.getByRole('dialog')).toContainText('6 of 6 selected');
  await on('Deselect matching').click();
  await page.getByLabel('Filter transfer items').fill('Slot 0');
  await on('Select matching').click();
  await on('Open in Dual Gladiators').click();
  await expect(page.getByText(/Space Combat Edition · Offline files/)).toBeVisible();
  await expect(on('Back up both sticks')).toHaveCount(0);
  for (const side of ['Left', 'Right']) await expect(page.getByRole('region', { name: side + ' Gladiator' }))
    .toContainText(side + ' Gladiator · Slot 0');
});

async function connectPair(page: Page) {
  await virtualUsb(page);
  await page.goto('/');
  const on = (name: string) => button(page, name);
  await on('Connect controller').click();
  await on('Switch controller').click();
  await on('Open another').click();
  await invoke(page, 'leftGrip');
  await invoke(page, 'other');
  await on('Connect controller').click();
  await expect(page.locator('.device-card b')).toContainText('EVO L');
  await on('Switch controller').click();
  await on('Dual Gladiators').click();
  await on('Back up both sticks').click();
  return on;
}

test('a two-controller USB backup checks both primaries and releases both workspaces', async ({ page }) => {
  const on = await connectPair(page);
  const dialog = modal(page);
  await dialog.getByLabel(/Include only the primary/).check();
  await on('Read and verify both').click();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toContainText('Verified 2 copies', { timeout: 10000 });
  expect(await invoke(page, 'pairStatus')).toEqual([0, 0].map(() => ({
    commands: [{ name: 'profile', arg: 0 }], writes: 0, macroWrites: 0, slot: 0,
  })));
  await on('Done').click();
  await on('Edit right stick').click();
  await expect(on('Switch controller')).toBeEnabled();
});

test('refuse a partial USB archive when the right profile changed', async ({ page }) => {
  const on = await connectPair(page);
  const dialog = modal(page);
  await invoke(page, 'drift');
  await dialog.getByLabel(/Include only the primary/).check();
  await on('Read and verify both').click();
  await expect(dialog).toContainText(/Right · The configuration changed/);
  await expect(on('Save library ZIP')).toHaveCount(0);
  await expect(on('Read and verify both')).toBeDisabled();
  expect(await invoke(page, 'pairStatus')).toEqual([0, 0].map(() => ({
    commands: [], writes: 0, macroWrites: 0, slot: 0,
  })));
});

test('read each USB inventory from the correct hand before saving just the reported slots', async ({ page }) => {
  const on = await connectPair(page);
  await invoke(page, 'onboard');
  const dialog = modal(page);
  await on('Read right inventory').click();
  await expect(dialog.locator('section').filter({ hasText: 'Right ·' })).toContainText('Reported slots · 0, 2');
  await on('Read left inventory').click();
  await expect(dialog.locator('section').filter({ hasText: 'Left ·' })).toContainText('Reported slots · 0');
  await expect(on('Read and verify both')).toBeEnabled();
  await on('Read and verify both').click();
  await expect(dialog).toContainText('Verified 3 copies', { timeout: 12000 });
  await expect(dialog).toContainText('Right Gladiator · Slot 2');
  await expect(dialog).not.toContainText('Left Gladiator · Slot 2');
  expect(await invoke(page, 'pairStatus')).toEqual([[0], [0, 2, 0]].map(args => ({
    commands: args.map(arg => ({ name: 'profile', arg })), writes: 0, macroWrites: 0, slot: 0,
  })));
});

test('a disconnect on the first stick while reading the other suppresses the ZIP', async ({ page }) => {
  const on = await connectPair(page);
  const dialog = modal(page);
  await dialog.getByLabel(/Include only the primary/).check();
  await on('Read and verify both').click();
  await page.waitForFunction(() => (window as any).usbTest.pairStatus()[1].commands.length === 1);
  await invoke(page, 'lostSource');
  await expect(dialog).toContainText('A controller disconnected during the backup');
  await expect(on('Save library ZIP')).toHaveCount(0);
  await on('Cancel').click();
  await expect(on('Back up both sticks')).toBeDisabled();
});
