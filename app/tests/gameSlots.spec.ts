import { test, expect } from '@playwright/test';
import { invoke, virtualUsb } from './usbFixture';

for (const changed of [false, true]) test(changed ? 'XT2 refuses a different profile in the same slot after starting detection' :
  'desktop watches a game and switches a virtual WebHID controller with no flash writes', async ({ page }) => {
  await virtualUsb(page);
  await page.addInitScript(() => {
    let current: string[] = [];
    Object.assign(window, { unleashed: {
      running: async () => {
        if (document.documentElement.dataset.revoke) await new Promise<void>((resolve, reject) => {
          const request = indexedDB.open('vkb-unleashed');
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const tx = request.result.transaction('rules', 'readwrite');
            tx.objectStore('rules').clear();
            tx.oncomplete = () => { request.result.close(); resolve(); };
            tx.onabort = () => reject(tx.error);
          };
        });
        return current;
      },
      platform: 'linux',
      watch: (_names: string[], callback: (matches: string[]) => void) => {
        const report = (event: Event) => callback(current = (event as CustomEvent).detail);
        window.addEventListener('games', report);
        return () => window.removeEventListener('games', report);
      },
    } });
  });
  await page.goto('/?tab=games');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await invoke(page, 'onboard');
  await button('Connect controller').click();
  await button('Read onboard profiles').click();
  await expect(page.getByText('2 stored profiles')).toBeVisible();
  for (const slot of [2, 0]) {
    await button('Add rule').click();
    if (slot) await page.getByLabel('Executable name').fill('Simulator');
    else await page.getByLabel('When all matched games close').check();
    await page.locator('dialog select').selectOption('slot:' + slot);
    await expect(button('Save rule')).toBeDisabled();
    await button('Verify slot ' + slot).click();
    await button('Save rule').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  if (!changed) await page.screenshot({ path: 'test-results/game-slots.png', fullPage: true });
  await button('Start watching').click();
  await expect(page.getByRole('dialog')).toContainText('on-the-fly');
  await button('Enable for this session').click();
  await expect(page.getByText('Watching', { exact: true })).toBeVisible();
  const signal = (names: string[]) => page.evaluate(detail => window.dispatchEvent(new CustomEvent('games', { detail })), names);
  if (changed) {
    await invoke(page, 'onboard', 0x8c);
    await signal(['Simulator']); await signal(['Simulator']);
    await expect(page.getByText(/Slot 2 changed/).first()).toBeVisible();
    await expect(button('Start watching')).toBeVisible();
    expect(await invoke(page, 'active')).toEqual({ reported: 0, startup: 0, selector: 0, writes: 0 });
    return;
  }
  await signal(['Simulator']);
  expect((await invoke(page, 'active')).reported).toBe(0);
  await signal(['Simulator']);
  await expect(page.getByText('Simulator · Slot 2 is active.')).toBeVisible();
  expect(await invoke(page, 'active')).toMatchObject({ reported: 2, startup: 0 });
  await signal([]); await signal([]);
  await expect(page.getByText('When games close · Slot 0 is active.')).toBeVisible();
  // Revoke access in a separate transaction while the last game check is pending.
  await page.evaluate(() => { document.documentElement.dataset.revoke = 'true'; });
  await signal(['Simulator']); await signal(['Simulator']);
  await expect(page.getByText(/Game rules changed in another workspace/).first()).toBeVisible();
  await expect(button('Start watching')).toBeVisible();
  expect((await invoke(page, 'active')).reported).toBe(0);
  const result = await invoke(page, 'state');
  expect(result.commands.map((c: { arg: number }) => c.arg)).toEqual([2, 0, 0, 2, 0, 0, 2, 0, 0x52, 0, 0x50, 2, 0]);
  expect(result.writes).toBe(0);
});
