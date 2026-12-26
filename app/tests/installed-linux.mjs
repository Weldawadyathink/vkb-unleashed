// Launch exactly the installed desktop entry, without Electron automation
// flags. A successful Playwright launch alone does not check this path.
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const entry = '/usr/bin/vkb-unleashed';
const exe = '/opt/vkb-unleashed/vkb-unleashed';
const get = (name, args) => execFileSync(name, args, { encoding: 'utf8' });

assert.equal(process.platform, 'linux');
assert.notEqual(process.getuid(), 0);
for (const file of ['/opt/vkb-unleashed', exe, '/opt/vkb-unleashed/resources/app.asar', '/opt/vkb-unleashed/resources/usb-info']) {
  const info = await stat(file);
  assert.equal(info.uid, 0, file);
  assert.equal(info.mode & 0o7777, file.endsWith('app.asar') ? 0o644 : 0o755, file);
}
assert.equal((await stat(entry)).ino, (await stat(exe)).ino);
const data = await mkdtemp(path.join(tmpdir(), 'vkb-unleashed-installed-'));
const args = ['--user-data-dir=' + data];
const child = spawn(entry, args, { stdio: 'inherit' });
const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
try {
  let renderer;
  for (let attempt = 0; attempt < 100; attempt++) {
    assert.equal(child.signalCode, null, 'Direct launch terminated by ' + child.signalCode);
    assert.equal(child.exitCode, null, 'Direct launch exited early.');
    const processes = get('ps', ['-u', String(process.getuid()), '-ww', '-o', 'pid=,ppid=,args=']).split('\n')
      .map(line => /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line)).filter(Boolean);
    const descendants = new Set([String(child.pid)]);
    // Chromium launches its renderer via a zygote.
    for (let i = 0; i < 5; i++) for (const [, id, parent] of processes) {
      if (descendants.has(parent)) descendants.add(id);
    }
    renderer = processes.find(([, id, , cmd]) => descendants.has(id) && cmd.includes('--type=renderer'));
    if (renderer && get('xwininfo', ['-root', '-tree']).includes('"VKB Unleashed"')) break;
    renderer = undefined;
    await delay(200);
  }
  assert.ok(renderer, 'No renderer and application window appeared.');
  assert.doesNotMatch(renderer[3], /--no-sandbox|--disable-seccomp-filter-sandbox/);
  const status = await readFile('/proc/' + renderer[1] + '/status', 'utf8');
  assert.match(status, /^NoNewPrivs:\s+1$/m);
  assert.match(status, /^Seccomp:\s+2$/m);
  assert.match(status, /^CapEff:\s+0+$/m);
  console.log('Direct launch opened the window with a filtered, unprivileged renderer.');
  await promisify(execFile)(entry, args, { timeout: 12000 });
  assert.equal(child.exitCode, null);
  assert.equal(child.signalCode, null);
  console.log('Second launch reused the running application.');
} finally {
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM');
    const timeout = setTimeout(() => child.kill('SIGKILL'), 5000);
    await exited;
    clearTimeout(timeout);
  }
  await rm(data, { recursive: true, force: true, maxRetries: 4 });
}
