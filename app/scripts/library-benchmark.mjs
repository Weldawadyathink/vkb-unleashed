// Synthetic offline timings for the import worker. Excludes file selection,
// validation, IndexedDB, and the user interface. No user files or USB access.
import { build } from 'vite';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

async function load(entry) {
  const built = await build({ configFile: false, logLevel: 'error', build: {
    write: false, lib: { entry: 'src/core/' + entry + '.ts', formats: ['es'] },
  } });
  const chunk = (Array.isArray(built) ? built[0] : built).output.find(o => o.type === 'chunk');
  return import('data:text/javascript;base64,' + Buffer.from(chunk.code).toString('base64'));
}

const { mergePlan } = await load('libraryTransfer');
const { crc32Stm32 } = await load('bytes');
const count = 4096;
const seed = Uint8Array.from({ length: 4096 }, (_, i) => (i * 31 + (i >>> 4)) & 255);
const copies = Array.from({ length: count }, (_, i) => ({
  type: 'profile', backup: false, name: 'Slot ' + i, device: 'VKB', description: '', file: seed.slice(),
}));
const distinct = copies.map((item, i) => {
  const file = item.file.slice();
  new DataView(file.buffer).setUint32(228, i, true);
  return { ...item, file };
});
const conflict = distinct.map(item => ({ ...item, name: 'Common' }));
const notes = copies.map((item, i) => ({ ...item, name: 'Common', description: 'Notes ' + i }));
function measure(label, action) {
  const times = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    action();
    times.push(performance.now() - start);
  }
  console.log(label.padEnd(44) + times.sort((a, b) => a - b)[2].toFixed(1) + ' ms');
}

console.log('4,096 synthetic 4 KiB profiles · median of five runs');
measure('Controller checksums across 16 MiB', () => {
  let checksum = 0;
  for (const row of distinct) checksum ^= crc32Stm32(row.file);
  assert.equal(checksum, 0);
});
measure('Add one unique profile to the library', () =>
  assert.equal(mergePlan(distinct, [{ ...copies[0], name: 'Another' }]).items.length, 1));
measure('Add all to an empty library', () => assert.equal(mergePlan([], distinct).items.length, count));
measure('Check for duplicates', () => assert.equal(mergePlan(distinct, distinct).skipped, count));
measure('Same name with distinct file data', () => assert.equal(mergePlan([], conflict).renamed, count - 1));
measure('Identical files with distinct names', () => assert.equal(mergePlan(copies, copies).skipped, count));
measure('Same name and data with distinct notes', () => assert.equal(mergePlan([], notes).renamed, count - 1));
