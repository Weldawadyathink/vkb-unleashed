import { test, expect } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

for (const width of [1440, 390]) test('two upright EVO Premium grips have independent contact checks for triggers, switch and encoder · ' + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 960 });
  await page.goto('/?demo=dual');
  for (const hand of ['Left', 'Right']) {
    const card = page.getByRole('region', { name: hand + ' Gladiator' });
    await expect(card.getByText('Upright', { exact: true })).toBeVisible();
    await expect(card).toContainText('Diagram · NXT EVO · Premium');
    await expect(card.locator('.contact-check summary')).toContainText('0 of 34');
    const button = (name: string) => card.getByRole('button', { name, exact: true });
    const diagram = card.getByRole('group', { name: 'Stick diagram' });
    const tap = (n: number) => card.getByRole('button', { name: new RegExp('^Tap ' + hand.toLowerCase() + ' contact ' + n + ' ') });
    let done = 0;
    for (const [label, lines, tip] of [
      ['Main trigger', [10, 9], 'second stages'],
      ['Rapid-fire trigger', [35, 36], 'extra trigger'],
      ['Sw1 · base switch', [3, 4], 'spring-loaded switch'],
      ['Base dial', [1, 2], 'rotary encoder'],
    ] as const) {
      await button(label).click();
      await expect(card.locator('.dual-contacts')).toContainText(tip);
      for (const line of lines) {
        await tap(line).click();
        await expect(card.locator('.dual-readings')).toContainText('Last press' + line + ' · ');
        await expect(card.locator('.contact-check summary')).toContainText(++done + ' of 34');
        await expect(diagram.locator('.lit')).toHaveCount(0);
      }
    }
    await button('Main trigger').click();
    await card.getByRole('button', { name: /Demo controls/ }).click();
    await button('Trigger 1').click();
    await expect(tap(10)).toBeDisabled();
    await tap(9).click();
    await expect(card.locator('.dual-contact.held')).toContainText('Trigger 1');
    await button('Release all').click();
    await expect(tap(10)).toBeEnabled();
    await card.getByRole('button', { name: /Demo controls/ }).click();
    await button('Sw1 · base switch').click();
  }
  await page.screenshot({ path: 'test-results/evo-pair-' + width + '.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
});

test('a simulated USB pair offers instructions and no demo taps', async ({ page }) => {
  await virtualUsb(page);
  await page.goto('/');
  const action = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await action('Connect controller');
  await action('Switch controller');
  await action('Open another');
  await invoke(page, 'leftGrip');
  await invoke(page, 'other');
  await action('Connect controller');
  await action('Switch controller');
  await action('Dual Gladiators');
  const right = page.getByRole('region', { name: 'Right Gladiator' });
  await right.getByRole('button', { name: 'Rapid-fire trigger' }).click();
  await expect(page.getByRole('button', { name: /^Tap (left|right) contact/ })).toHaveCount(0);
  // The first extended report establishes resting contacts. A tap that
  // starts before that sample is indistinguishable from an already held line.
  await expect(right.locator('.contact-check summary')).toContainText('0 of 34');
  await invoke(page, 'tap', 35);
  await invoke(page, 'tap', 36);
  await expect(right.locator('.contact-check summary')).toContainText('2 of 34');
  await expect(right.locator('.dual-readings')).toContainText('Rapid fire down');
  expect((await invoke(page, 'state')).writes).toBe(0);
});
