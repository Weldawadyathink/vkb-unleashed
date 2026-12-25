import type { Page } from '@playwright/test';
import { build } from 'vite';

let setup: string;
export async function virtualUsb(page: Page) {
  if (!setup) {
    const bundle = await build({ configFile: false, logLevel: 'error', build: {
      write: false, lib: { entry: 'tests/virtualUsb.ts', name: 'usbTestPeer', formats: ['iife'] },
    } });
    const chunk = (Array.isArray(bundle) ? bundle[0] : bundle).output.find(o => o.type === 'chunk');
    if (!chunk) throw new Error('Could not build virtual USB test device.');
    setup = chunk.code;
  }
  await page.addInitScript({ content: setup });
}
export const invoke = (page: Page, method: string, arg?: boolean | number) =>
  page.evaluate(([method, value]) => (window as any).usbTest[method as string](value), [method, arg]);
