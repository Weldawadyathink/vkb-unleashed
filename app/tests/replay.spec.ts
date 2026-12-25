import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { invoke, virtualUsb } from './usbFixture';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const file = (name: string, text: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
const input = (page: Page) => page.getByLabel('Choose input recording');
const csv = 'time_ms,report_id,hex_data\n0,1,01 00\n500,1,ff 01\n550,1,88 00\n';
const layout = JSON.stringify({ vendorId: 0x231d, collections: [{ usagePage: 1, usage: 4, inputReports: [{ reportId: 1, items: [
  { reportSize: 8, reportCount: 1, usages: [0x10030], logicalMinimum: 0, logicalMaximum: 255 },
  { reportSize: 1, reportCount: 8, isRange: true, usageMinimum: 0x90001, usageMaximum: 0x90008 },
] }] }] });

async function start(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Controller tester/ }).click();
}

for (const width of [1440, 390]) test('offline USB replay, short presses, rewind and timing at ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 975 });
  await page.addInitScript(() => Object.defineProperty(navigator, 'hid', { value: undefined }));
  await start(page);
  const capture = file('sample.csv', csv);
  await input(page).setInputFiles(capture);
  await expect(page.getByText(/Raw USB input/)).toBeVisible();
  await expect(page.getByText('Recorded USB inputs')).toBeVisible();
  await expect(page.locator('.packets')).toContainText('01 00');
  await button(page, 'Controllers').click();
  await input(page).setInputFiles([file('descriptor.json', layout), capture]);
  const x = page.getByRole('meter', { name: 'X', exact: true });
  await expect(x).toHaveAttribute('aria-valuenow', '1');
  await button(page, 'Next sample').click();
  await expect(button(page, 'Button 1')).toHaveAttribute('aria-pressed', 'true');
  await expect(x).toHaveAttribute('aria-valuenow', '255');
  if (process.env.VKB_SCREENSHOTS) await page.screenshot({ path: 'test-results/replay-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
  await button(page, 'Previous sample').click();
  await expect(button(page, 'Button 1')).toHaveAttribute('aria-pressed', 'false');
  await page.getByLabel('Playback speed').selectOption('4');
  await button(page, 'Play').click();
  await expect(button(page, 'Replay')).toBeEnabled();
  await expect(x).toHaveAttribute('aria-valuenow', '136');
  await button(page, 'Event log').click();
  await expect(page.getByRole('table')).toContainText('50.0 ms');
  await button(page, 'Timing').click();
  await expect(page.getByText('2 measured intervals')).toBeVisible();
  await button(page, 'First sample').click();
  await expect(page.getByText(/Waiting for two readings/)).toBeVisible();
  await button(page, 'Last sample').click();
  await expect(page.getByText('2 measured intervals')).toBeVisible();
  await button(page, 'Controllers').click();
  await button(page, 'Home').click();
});

test('opens a saved capture after unplugging and never reopens or changes the device', async ({ page }) => {
  await virtualUsb(page);
  await start(page);
  await button(page, 'Choose USB device').click();
  await button(page, 'Capture').click();
  await invoke(page, 'trigger', true);
  await expect(button(page, 'Button 1')).toHaveAttribute('aria-pressed', 'true');
  await invoke(page, 'trigger', false);
  await invoke(page, 'disconnect');
  await expect(page.locator('.connection')).toHaveText('Disconnected');
  const result = page.waitForEvent('download');
  await button(page, 'Save replay').click();
  const recording = await readFile(await (await result).path());
  expect(recording.toString()).not.toContain('Gladiator');
  page.once('dialog', d => d.accept());
  await button(page, 'Controllers').click();
  await input(page).setInputFiles({ name: 'sample.vkbtest', mimeType: 'application/octet-stream', buffer: recording });
  await expect(page.getByText('Offline replay')).toBeVisible();
  await button(page, 'Last sample').click();
  await button(page, 'Event log').click();
  await expect(page.getByRole('table')).toContainText('Release');
  await button(page, 'Controllers').click();
  expect(await invoke(page, 'state')).toMatchObject({ open: false, writes: 0, commands: [] });
});

test('shows a recoverable parsing error and then reads an Input monitor service report', async ({ page }) => {
  await start(page);
  await input(page).setInputFiles(file('bad.csv', csv + '100,1,kk'));
  await expect(page.getByRole('alert')).toContainText('sample 4');
  const monitor = 'time_ms,report_id,length,hex_data\r\n10,8,5,13 02 01 ff 00';
  await input(page).setInputFiles(file('vkb-input.csv', monitor));
  await expect(button(page, 'Replay')).toBeDisabled();
  await button(page, 'Input monitor').click();
  await expect(page.getByText(/Encoder positions/)).toContainText('255');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('plays older Gamepad CSV without WebHID and can stop during a long pause', async ({ page }) => {
  await start(page);
  const game = 'time_ms,source,axes,button_levels\n0,Gamepad,0 1,0\n90000,Gamepad,-1 0,0.7';
  await input(page).setInputFiles(file('game.csv', game));
  await expect(page.getByText(/Playback treats 50%/)).toBeVisible();
  await button(page, 'Play').click();
  await button(page, 'Pause').click();
  await page.getByLabel('Recording position').press('End');
  await expect(button(page, 'Button 1')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('meter', { name: 'Axis 1' })).toHaveAttribute('aria-valuenow', '-1');
  await expect(button(page, 'USB reports')).toHaveCount(0);
});

test('opens a dropped CSV directly from Home and releases it after returning to Controllers', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Connect controller').waitFor();
  await page.evaluate(text => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([text], 'raw.csv', { type: 'text/csv' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer, cancelable: true }));
  }, csv);
  await expect(page.getByText('Offline replay')).toBeVisible();
  await button(page, 'Controllers').click();
  await expect(button(page, 'Open recording')).toBeEnabled();
  await button(page, 'Home').click();
  await page.getByRole('button', { name: /Controller tester/ }).click();
  await expect(button(page, 'Open recording')).toBeEnabled();
});
