import { test, expect } from '@playwright/test';

for (const width of [1440, 768, 390]) test('the web app links all eight desktop packages at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 880 });
  await page.goto('/');
  const open = page.getByRole('button', { name: 'Get desktop app' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Get the desktop app' });
  await expect(dialog).toBeVisible();
  const title = await dialog.getByText(/^VKB Unleashed /).first().innerText();
  const version = title.match(/\b\d+\.\d+\.\d+\b/)?.[0];
  expect(version).toBeDefined();
  const prefix = 'https://github.com/Weldawadyathink/vkb-unleashed/releases/download/v' + version + '/';
  const link = (name: string) => dialog.getByRole('link', { name, exact: true });
  for (const [name, suffix] of [
    ['macOS for Apple Silicon', 'macos-arm64.zip'], ['macOS for Intel Mac', 'macos-x64.zip'],
    ['Windows for Intel / AMD', 'windows-x64.zip'], ['Windows for Windows on Arm', 'windows-arm64.zip'],
    ['Debian / Ubuntu for Intel / AMD', 'linux-x64.deb'], ['Debian / Ubuntu for 64-bit Arm', 'linux-arm64.deb'],
    ['Portable Linux for Intel / AMD', 'linux-x64.tar.gz'], ['Portable Linux for 64-bit Arm', 'linux-arm64.tar.gz'],
  ]) {
    await expect(link('Download ' + name)).toHaveAttribute('href', prefix + 'VKB-Unleashed-' + version + '-' + suffix);
  }
  await expect(link('SHA-256 checksums')).toHaveAttribute('href', prefix + 'SHA256SUMS.txt');
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.screenshot({ path: 'test-results/downloads-' + width + '.png' });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
});

test('the desktop download link opens the picker directly', async ({ page }) => {
  await page.goto('/?downloads');
  await expect(page.getByRole('link', { name: 'Download macOS for Apple Silicon' })).toBeVisible();
});
