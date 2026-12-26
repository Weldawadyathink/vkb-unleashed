import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cfgEncrypt, loadBlockFile } from '../src/core/block';
import { demoBlock, MockStick } from '../src/core/mock';
import { readMacros, writeMacros } from '../src/macroTransfer';
import { applyToStick, connectDemo } from '../src/session';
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
    if (name === 'XT2') {
      const expected = loadBlockFile(new Uint8Array(bytes));
      const session = await connectDemo();
      const stored = await applyToStick(session, expected, () => {});
      expect(stored).toEqual(expected);

      // A separate Save in VKBDevCfg after reading slot 0 on the reconnected simulator.
      if (process.env.VKB_VENDOR_XT2_READBACK) {
        const saved = await readFile(process.env.VKB_VENDOR_XT2_READBACK);
        expect(sha(saved)).toBe(after);
        expect(saved).toEqual(bytes);
      }

      // Local control transfer bodies from the simulated device, without
      // report IDs. Only replay the exact synthetic test on an in-memory peer.
      if (process.env.VKB_VENDOR_XT2_REPORTS) {
        const reports = await readFile(process.env.VKB_VENDOR_XT2_REPORTS);
        expect(reports).toHaveLength(33 * 128);
        expect(sha(reports)).toBe('5ec182db2fa3fca503f7cd0d64cc9f91549a8c571a8cf6cfe8303110b6877e2f');
        const peer = new MockStick();
        for (let p = 0; p < reports.length; p += 128) await peer.send(reports.subarray(p, p + 128));
        expect(peer.writes).toBe(1);
        expect(peer.flash).toEqual(stored);
      }
    }
  });
}

// The file saved by VKBDevCfg after a simulated C6 read contains two B1
// assignments, a delay, and eight 100/100 ms press and release pairs.
test('exchange a complete XT2 macro bank with VKBDevCfg 0.94.52', async ({ page }) => {
  const synthetic = Buffer.alloc(1024, 255);
  synthetic[0] = synthetic[16] = 0x80;
  synthetic.set([0x7c, 0], 4);
  synthetic.fill(0x8a, 0x3b0, 0x3c0);
  synthetic[0x3c0] = 0xfe;
  const buffer = fixtureDir ? await readFile(join(fixtureDir, 'vendor-xt2.mcr')) : synthetic;
  expect(buffer).toEqual(synthetic);
  expect(sha(buffer)).toBe('febafe48f8b1b342d6bc291255e75c04de28d8fde943500a7ebb4bf978f12c34');

  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await page.goto('/');
  await field('Choose profile file').setInputFiles({ name: 'buttons.mcr', mimeType: 'application/octet-stream', buffer });
  await expect(field('Enable macros')).not.toBeChecked();
  await expect(field('Timing set')).toHaveValue('1');
  await expect(field('Joystick button')).toHaveValue('1');
  await field('Joystick button').fill('62');
  await click('Step 2');
  await field('Step action').selectOption('button');
  await field('Joystick button').fill('37');
  await click('Step 3');
  await expect(field('Step action')).toHaveValue('void');
  await field('Delay (ms)').fill('250');
  await click('Step 4');
  await field('Step action').selectOption('macro');
  await field('Macro number').fill('3');
  await click('Timing sets');
  await expect(field('Press (ms)')).toHaveValue('100');
  await field('Press (ms)').fill('80');
  await field('Release (ms)').fill('160');
  await field('Release ×10').check();
  await click('Sequences');
  await click('Macro 3');
  await field('Timing set').selectOption('7');
  await field('Continue to next macro').check();
  await click('Macro 4');
  await click('Step 1');
  await field('Step action').selectOption('button');
  await field('Joystick button').fill('113');
  await click('Macro 118');
  await click('Step 4');
  await field('Step action').selectOption('button');
  await expect(field('Joystick button')).toHaveAttribute('max', '127');
  await field('Joystick button').fill('127');
  await field('Joystick button').blur();
  await expect(field('Joystick button')).toHaveValue('127');
  await field('Timing set').selectOption('4');
  await page.keyboard.press('Control+s');
  const download = page.waitForEvent('download');
  await click('Export .mcr');
  const bytes = await readFile(await (await download).path());
  expect(sha(bytes)).toBe('b5c3267c34522b0ac4afd5fec1af86fc8a2d440dfe95fa35418c8e11d481fb06');
  if (fixtureDir) expect(bytes).toEqual(await readFile(join(fixtureDir, 'vendor-xt2-edit.mcr')));

  // Send the actual browser export to the same synthetic identity. The
  // digest covers the nine feature report bodies from VKBDevCfg's Device
  // Set, including the unused bytes at the end of the last report.
  const session = await connectDemo();
  const stick = session.transport as MockStick;
  stick.macros.set(buffer);
  const before = await readMacros(session);
  const sent: Uint8Array[] = [];
  const send = stick.send.bind(stick);
  stick.send = frame => { sent.push(frame.slice()); return send(frame); };
  const result = await writeMacros(session, before, new Uint8Array(bytes), () => {});
  expect(Buffer.from(result)).toEqual(bytes);
  const start = sent.findIndex(f => f[0] === 0xa5 && f[1] === 0x87);
  expect(start).toBeGreaterThan(0);
  expect(sent.slice(start + 9).map(f => f[1])).toEqual([0xc6]);
  expect(sha(Buffer.concat(sent.slice(start, start + 9)))).toBe('5009978cd5f5d1ebcba43e80a6afbaa5fb95a44984be266fd356bc1cf935b70f');
});
