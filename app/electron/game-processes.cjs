'use strict';

const { execFile } = require('node:child_process');
const { open } = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { processNames, validRequest } = require('./policy.cjs');

const execute = promisify(execFile);
const limits = { windowsHide: true, timeout: 3000, maxBuffer: 4 * 1024 * 1024 };

// The native picker supplies the only file path. Keep it out of the renderer,
// errors, library and process query. Never launch the selected executable.
async function pickedGame(file, platform, run = execute) {
  if (!file) return;
  const paths = platform === 'win32' ? path.win32 : path.posix;
  let name = paths.basename(file);
  if (platform === 'darwin' && /\.app$/i.test(name)) {
    try {
      const { stdout } = await run('/usr/bin/plutil', ['-extract', 'CFBundleExecutable', 'raw', '-o', '-', '--',
        paths.join(file, 'Contents', 'Info.plist')], { ...limits, maxBuffer: 4096 });
      name = stdout.replace(/\r?\n$/, '');
    } catch { throw new Error('Unable to read the application name. Enter its executable name manually.'); }
  }
  if (!validRequest([name]) || /\.(?:lnk|url|desktop)$/i.test(name) || (platform === 'win32' && !/\.exe$/i.test(name)))
    throw new Error('Choose the game executable itself or type its name.');
  return name;
}

const wine = /^wine(?:32|64)?(?:-preloader)?$/i;

// Wine can replace argv[0] with the Windows executable. Only consider complete,
// NUL-terminated names from known Wine loaders. Never match later arguments.
function wineName(bytes) {
  const end = bytes.indexOf(0);
  if (end <= 0) return;
  const name = path.win32.basename(bytes.toString('utf8', 0, end));
  if (/\.exe$/i.test(name) && validRequest([name]) && !name.includes('\uFFFD')) return name.toLowerCase();
}

async function wineProcess(pid) {
  try {
    const file = await open('/proc/' + pid + '/cmdline', 'r');
    try {
      const block = Buffer.alloc(4096);
      const { bytesRead } = await file.read(block, 0, block.length, 0);
      return wineName(block.subarray(0, bytesRead));
    } finally { await file.close(); }
  } catch (e) {
    if (e.code !== 'ENOENT' && e.code !== 'ESRCH') throw e;
    // A process exited between ps and open.
  }
}

async function linuxNames(output, includeWine, lookup = wineProcess) {
  const names = new Set(), loaders = [];
  for (const line of output.split('\n')) {
    const match = /^\s*([1-9]\d{0,9})\s+(\/.+)$/.exec(line);
    if (!match) continue;
    const name = path.posix.basename(match[2]).toLowerCase();
    names.add(name);
    if (includeWine && wine.test(name)) loaders.push(match[1]);
  }
  // Bound concurrent file descriptors even when many Wine prefixes are active.
  for (let i = 0; i < loaders.length; i += 8) {
    const batch = await Promise.all(loaders.slice(i, i + 8).map(lookup));
    for (const name of batch) if (name) names.add(name);
  }
  return names;
}

async function snapshot(names, platform = process.platform, run = execute, directory = path.resolve(__dirname, '../build')) {
  const win = platform === 'win32', mac = platform === 'darwin';
  const command = win ? path.win32.join(directory, 'game-names.exe')
    : mac ? '/bin/ps' : '/usr/bin/ps';
  const args = win ? [] : mac ? ['-axww', '-o', 'comm=']
    : ['-u', String(process.getuid()), '-ww', '-o', 'pid=,exe='];
  const { stdout } = await run(command, args, win ? { ...limits, encoding: 'buffer' } : limits);
  const found = win || mac ? processNames(stdout, platform) : await linuxNames(stdout, names.some(name => /\.exe$/i.test(name)));
  // At least the running app itself should be visible. An unreadable process
  // listing must never fire a rule for all games closing.
  if (!found.size) throw new Error('No executable names were visible.');
  return found;
}

function matching(names, found) {
  return names.filter(name => found.has(name.toLowerCase()));
}

async function running(names, scan = snapshot) {
  if (!names.length) return [];
  try { return matching(names, await scan(names)); }
  catch { throw new Error('Unable to check running games.'); }
}

// One scan for all controllers, even with a minimized renderer. Snapshot
// membership before the await so a replacement watcher cannot receive a stale match.
function gameWatches(trusted, { scan = snapshot, schedule = setTimeout, cancel = clearTimeout, count = () => {} } = {}) {
  const watches = new Map();
  let timer, busy = false;
  function stop(id) {
    const previous = watches.size;
    if (id === undefined) watches.clear();
    else watches.delete(id);
    if (previous !== watches.size) count(watches.size);
    if (!watches.size && timer !== undefined) { cancel(timer); timer = undefined; }
  }
  async function tick() {
    busy = true;
    timer = undefined;
    const batch = [...watches.entries()];
    let found;
    try { found = await scan(batch.flatMap(([, w]) => w.names)); }
    catch { found = null; }
    for (const [id, watch] of batch) {
      if (watches.get(id) !== watch) continue;
      try {
        if (trusted(watch.frame)) {
          watch.frame.send('games:match', id, found ? matching(watch.names, found) : null);
          if (found) continue;
        }
      } catch { /* Window closed while sending. */ }
      stop(id);
    }
    busy = false;
    if (watches.size) timer = schedule(tick, 4000);
  }
  function watch(event, id, names) {
    const frame = event.senderFrame;
    if (!trusted(frame) || !Number.isSafeInteger(id) || !validRequest(names)) return;
    if (!names.length || (!watches.has(id) && watches.size >= 64)) {
      stop(id);
      frame.send('games:match', id, null);
      return;
    }
    watches.set(id, { names, frame });
    count(watches.size);
    if (!busy && timer === undefined) timer = schedule(tick, 0);
  }
  function pause() {
    const previous = [...watches];
    stop();
    for (const [id, { frame }] of previous) {
      try {
        if (trusted(frame)) frame.send('games:paused', id);
      } catch { /* The renderer has already closed. */ }
    }
  }
  return { stop, watch, pause };
}

module.exports = { pickedGame, wineName, linuxNames, snapshot, matching, running, gameWatches };
