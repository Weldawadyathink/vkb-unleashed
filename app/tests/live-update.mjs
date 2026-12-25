import { _electron as electron } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const data = await mkdtemp(path.join(tmpdir(), 'vkb-unleashed-network-'));
try {
  const instance = await electron.launch({ args: ['--user-data-dir=' + data, 'tests/live-update.cjs'], timeout: 30000 });
  const proc = instance.process();
  proc.stdout.pipe(process.stdout);
  proc.stderr.pipe(process.stderr);
  const code = proc.exitCode ?? (await once(proc, 'exit'))[0];
  assert.equal(code, 0);
} finally {
  await rm(data, { recursive: true, force: true, maxRetries: 4 });
}
