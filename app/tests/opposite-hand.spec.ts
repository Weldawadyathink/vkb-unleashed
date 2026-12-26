import { test, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cfgEncrypt, loadBlockFile } from '../src/core/block';
import { demoBlock } from '../src/core/mock';
import { setLogicalButton } from '../src/core/schema';

const profile = (left: boolean) => {
  const block = demoBlock();
  if (left) block[0x332] ^= 1;
  setLogicalButton(block, 9, 57);
  // A reversed name must not defeat the check.
  return { name: left ? 'right.cfg' : 'left.cfg', buffer: Buffer.from(cfgEncrypt(block)), mimeType: 'application/octet-stream' };
};

for (const left of [true, false]) test('opposite-hand import keeps hardware local unless explicitly selected · ' + (left ? 'left' : 'right'), async ({ page }) => {
  const width = left ? 390 : 1440;
  await page.setViewportSize({ width, height: 870 });
  await page.goto(left ? '/?demo=left' : '/?demo');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  if (left) await button('Open navigation').click();
  await button('Profile library').click();
  const dialog = page.getByRole('dialog');
  const input = dialog.getByLabel('Choose profile file');
  await input.setInputFiles(profile(left));
  await expect(button('Keep calibration')).toHaveClass(/on/);
  await expect(dialog).not.toContainText('Opposite grip');
  await button('Back').click();
  await input.setInputFiles(profile(!left));
  await expect(dialog).toContainText('Opposite grip');
  await expect(dialog).toContainText('incoming profile uses a ' + (left ? 'right' : 'left') + '-hand grip');
  await expect(button('Select sections')).toHaveClass(/on/);
  await expect(dialog.locator('input:checked')).toHaveCount(0);
  await expect(button('Load into editor')).toBeDisabled();
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await button('Keep calibration').click();
  await expect(dialog).toContainText('set up for a different grip');
  await button('Select sections').click();
  await expect(button('Load into editor')).toBeDisabled();
  await dialog.getByLabel('Button assignments and logic').check();
  await expect(dialog.getByLabel('Modules and grips')).not.toBeChecked();
  await expect(dialog).not.toContainText('set up for a different grip');
  await button('Load into editor').click();
  if (left && !await button('Save profile').isVisible()) await button('Open navigation').click();
  await button('Save profile').click();
  const download = page.waitForEvent('download');
  await button('Export .cfg').click();
  const saved = loadBlockFile(new Uint8Array(await readFile(await (await download).path())));
  expect(saved).toEqual(loadBlockFile(profile(left).buffer));
});

const corpus = process.env.VKB_PROFILE_DIR;
test('original NXT pair is recognized in the library without relying on filenames', async ({ page }) => {
  test.skip(!corpus || !['NXT_Left.bak', 'NXT_Right.cfg'].every(name => existsSync(join(corpus, name))), 'Optional reference profiles');
  await page.goto('/');
  await page.getByLabel('Choose profile file').setInputFiles(join(corpus!, 'NXT_Left.bak'));
  await page.getByRole('button', { name: 'Profile library', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Choose profile file').setInputFiles(join(corpus!, 'NXT_Right.cfg'));
  await expect(dialog).toContainText('incoming profile uses a right-hand grip');
  await expect(dialog).toContainText('device-owned header');
  await expect(dialog.getByRole('button', { name: 'Load into editor' })).toBeDisabled();
});
