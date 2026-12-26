import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cfgEncrypt } from '../src/core/block';
import { demoBlock } from '../src/core/mock';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

// The three disabled thresholds VKBDevCfg changed on Save. Either use the
// original local test file or require the synthetic copy to match its digest.
async function original() {
  if (process.env.VKB_VENDOR_FIXTURE_DIR) return readFile(join(process.env.VKB_VENDOR_FIXTURE_DIR, 'vendor-xt2.cfg'));
  const b = demoBlock();
  b[0x31c] = 32;
  b[0x322] = b[0x329] = 8;
  return Buffer.from(cfgEncrypt(b));
}

test('match VKBDevCfg 0.94.52 before and after editing an XT2 EVO profile in the browser', async ({ page }) => {
  const buffer = await original();
  expect(sha(buffer)).toBe('178a54db9af02cba486e77e27726929657ccd0d4c5b6180f5e317204ff66bbd7');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await page.goto('/?tab=buttons');
  await field('Choose profile file').setInputFiles({ name: 'evo.cfg', mimeType: 'application/octet-stream', buffer });
  for (const [line, value] of [['36', '62'], ['3', '63']]) {
    await field('Line number').fill(line);
    await field('Joystick button').fill(value);
  }
  await click('Axes');
  await click('Axis 2');
  await field('Inverted').check();
  await field('Deadzone, centre / low (%)').fill('1.8');
  await click('Response curves');
  await field('Response preset').selectOption('35');
  await click('Save profile');
  const pending = page.waitForEvent('download');
  await click('Export .cfg');
  const bytes = await readFile(await (await pending).path());
  expect(sha(bytes)).toBe('00135719a42a8e7a2182cf0f16bc59db8a1df5524142e4b84264c1233b3f675e');
  if (process.env.VKB_VENDOR_FIXTURE_DIR)
    expect(bytes).toEqual(await readFile(join(process.env.VKB_VENDOR_FIXTURE_DIR, 'vendor-xt2-edit.cfg')));
});
