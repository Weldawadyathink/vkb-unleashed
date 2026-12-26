import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';

export async function savePlot(page: Page, name: 'axes' | 'comparison', rows: number, example?: string) {
  const request = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save plot PNG', exact: true }).click();
  const file = await request;
  expect(file.suggestedFilename()).toBe('controller-' + name + '.png');
  const data = await readFile(await file.path());
  expect(data.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(data.readUInt32BE(16)).toBe(1600);
  expect(data.readUInt32BE(20)).toBe(734 + 54 * rows);
  expect(data.length).toBeGreaterThan(15000);
  if (example) await file.saveAs('test-results/plot-' + example + '.png');
}
