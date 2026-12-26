import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cfgEncrypt } from '../src/core/block';
import { demoBlock } from '../src/core/mock';
import { vendorClassic, vendorExtended } from './vendorProfiles';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const fixtureDir = process.env.VKB_VENDOR_FIXTURE_DIR;

// The three disabled thresholds VKBDevCfg changed on Save. Either use the
// original local test file or require the synthetic copy to match its digest.
async function original(name: string, size: number) {
  if (fixtureDir) return readFile(join(fixtureDir, 'vendor-' + name + '.cfg'));
  const b = demoBlock().slice(0, size);
  b[0x31c] = 32;
  b[0x322] = b[0x329] = 8;
  return Buffer.from(cfgEncrypt(b));
}

for (const { name, size, before, after } of [vendorClassic, ...vendorExtended]) {
  test('match VKBDevCfg 0.94.52 before and after editing the ' + name + ' profile in the browser', async ({ page }) => {
    const format = name.toLowerCase();
    const buffer = await original(format, size);
    expect(sha(buffer)).toBe(before);
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    const field = (name: string) => page.getByLabel(name, { exact: true });
    await page.goto('/?tab=buttons');
    await field('Choose profile file').setInputFiles({ name: 'evo.cfg', mimeType: 'application/octet-stream', buffer });
    const outputs = name === 'Classic' ? [['10', '61']] : [['36', '62'], ['3', '63']];
    for (const [line, value] of outputs) {
      await field('Line number').fill(line);
      await field('Joystick button').fill(value);
    }
    if (name !== 'Classic') {
      await click('Axes');
      await click('Axis 2');
      await field('Inverted').check();
      await field('Deadzone, centre / low (%)').fill('1.8');
      await click('Response curves');
      await field('Response preset').selectOption('35');
    }
    await click('Save profile');
    const pending = page.waitForEvent('download');
    await click('Export .cfg');
    const bytes = await readFile(await (await pending).path());
    expect(sha(bytes)).toBe(after);
    if (fixtureDir) expect(bytes).toEqual(await readFile(join(fixtureDir, 'vendor-' + format + '-edit.cfg')));
  });
}
