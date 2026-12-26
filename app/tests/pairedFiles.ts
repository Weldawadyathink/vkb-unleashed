import { type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { cfgEncrypt, loadBlockFile } from '../src/core/block';

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const file = (name: string, b: Uint8Array) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(cfgEncrypt(b)) });
export async function save(page: Page) {
  await button(page, 'Save profile').click();
  const pending = page.waitForEvent('download');
  await button(page, 'Export .cfg').click();
  return loadBlockFile(new Uint8Array(await readFile(await (await pending).path())));
}
