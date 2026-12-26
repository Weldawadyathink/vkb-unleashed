import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { tmpdir } from 'node:os';
import games from '../electron/game-processes.cjs';

const { pickedGame, wineName, linuxNames, running, snapshot, gameWatches } = games;
test('the picker keeps just a validated executable name and handles cancelled dialogs', async () => {
  assert.equal(await pickedGame(undefined, 'darwin'), undefined);
  assert.equal(await pickedGame('C:\\Games\\Test Run\\Flight Simulator.exe', 'win32'), 'Flight Simulator.exe');
  assert.equal(await pickedGame('/home/test/flight sim', 'linux'), 'flight sim');
  for (const [name, os] of [['test.url', 'win32'], ['flight.lnk', 'win32'], ['test.desktop', 'linux'],
    ['bad\u202ename', 'linux'], ['bad\nname', 'darwin'], ['a'.repeat(129), 'darwin']]) {
    await assert.rejects(pickedGame(name, os), /executable/);
  }
});

test('macOS reads the executable in a bundle even when its name differs and never launches the selection', async () => {
  const file = '/Applications/Test Flight.app';
  assert.equal(await pickedGame(file, 'darwin', async (command, args, options) => {
    assert.equal(command, '/usr/bin/plutil');
    assert.deepEqual(args, ['-extract', 'CFBundleExecutable', 'raw', '-o', '-', '--', file + '/Contents/Info.plist']);
    assert.equal(options.shell, undefined);
    return { stdout: 'FlightSim\n' };
  }), 'FlightSim');
  await assert.rejects(pickedGame(file, 'darwin', async () => { throw new Error(file); }), e => !e.message.includes(file));
  await assert.rejects(pickedGame(file, 'darwin', async () => ({ stdout: '../outside\n' })), /executable/);
});

test('only an entire Wine process name can match, never an argument or a truncated prefix', async () => {
  assert.equal(wineName(Buffer.from('C:\\Games\\Sim X.exe\0--load\0ignore.exe\0')), 'sim x.exe');
  assert.equal(wineName(Buffer.from('/games/Sim X.EXE\0')), 'sim x.exe');
  for (const line of ['wine\0game.exe\0', 'test.exe', '\0', 'game.exe.ini\0', 'x\u202e.exe\0'])
    assert.equal(wineName(Buffer.from(line)), undefined);
  const output = '   56 /usr/bin/wine64-preloader\n  21 /usr/bin/Steam\n77 /games/X Plane\n 88 -\n 97 /usr/lib/wine\n';
  const probes = [];
  const probe = async pid => { probes.push(pid); return pid === '56' ? 'sim.exe' : undefined; };
  const found = await linuxNames(output, false, probe);
  assert.equal(found.has('x plane'), true);
  assert.deepEqual(probes, []);
  const all = await linuxNames(output, true, probe);
  assert.deepEqual(probes, ['56', '97']);
  assert.equal(all.has('sim.exe'), true);
  assert.deepEqual(await running(['Sim.exe', 'Unknown', 'Steam'], () => all), ['Sim.exe', 'Steam']);
});

test('Linux recognizes a simulated Wine loader with a Windows argv[0] via ps and procfs',
  { skip: process.platform !== 'linux' }, async () => {
    const temp = await mkdtemp(path.join(tmpdir(), 'vkb match test-'));
    const file = path.join(temp, 'wine64-preloader');
    let child;
    try {
      await copyFile('/usr/bin/sleep', file);
      child = spawn(file, ['15'], { argv0: 'C:\\Program Files\\Sim\\Unleashed Smoke Test.exe' });
      await once(child, 'spawn');
      assert.deepEqual(await running(['Unleashed Smoke Test.exe', 'Other.exe']), ['Unleashed Smoke Test.exe']);
    } finally {
      if (child?.pid && child.exitCode === null) { const stopped = once(child, 'exit'); child.kill(); await stopped; }
      await rm(temp, { recursive: true, force: true });
    }
  });

test('process checks have fixed commands, hide errors and skip empty requests', async () => {
  const game = 'Flight Demo';
  const names = await snapshot([game], 'darwin', async (file, args, options) => {
    assert.equal(file, '/bin/ps');
    assert.equal(args.includes(game), false);
    assert.equal(options.shell, undefined);
    return { stdout: '/Applications/Demo.app/Contents/MacOS/Flight Demo\n' };
  });
  assert.ok(names.has('flight demo'));
  await assert.rejects(snapshot(['Game.exe'], 'win32', async () => ({ stdout: 'No data' })), /visible/);
  assert.deepEqual(await running([], () => { throw new Error(); }), []);
  await assert.rejects(running(['Game'], () => { throw new Error('sensitive'); }), /Unable to check running games/);
});

test('one timer and one process snapshot serve all armed controllers, rejecting stale completions', async () => {
  const timers = new Map(), messages = [], scans = [];
  const schedule = (tick, ms) => { timers.set(tick, ms); return tick; };
  const run = delay => {
    assert.equal(timers.size, 1);
    const [fn, ms] = timers.entries().next().value;
    assert.equal(ms, delay);
    timers.delete(fn);
    return fn();
  };
  let resolve;
  const event = { senderFrame: { send: (...args) => messages.push(args) } };
  const { watch, stop } = gameWatches(frame => frame === event.senderFrame,
    { scan: names => { scans.push(names); return new Promise(done => { resolve = done; }); },
      schedule, cancel: timer => timers.delete(timer) });
  watch({}, 3, ['Bad']);
  watch(event, 1, ['A']);
  watch(event, 2, ['B']);
  const first = run(0);
  assert.deepEqual(scans, [['A', 'B']]);
  watch(event, 2, ['C']);
  resolve(new Set(['a', 'b']));
  await first;
  assert.deepEqual(messages, [['games:match', 1, ['A']]]);
  const second = run(4000);
  stop(1);
  resolve(new Set(['a', 'c', 'other']));
  await second;
  assert.deepEqual(messages[1], ['games:match', 2, ['C']]);
  stop();
  assert.equal(timers.size, 0);
});

test('Windows reads complete Unicode names with no arguments, paths, or game filters on the command line', async () => {
  const title = '模拟飞行 Épreuve.exe';
  const request = [title, 'Unknown.exe'];
  const result = await running(request, names => snapshot(names, 'win32', async (command, args, options) => {
    assert.equal(command, 'C:\\VKB\\resources\\game-names.exe');
    assert.deepEqual(args, []);
    assert.equal(options.encoding, 'buffer');
    assert.equal(options.shell, undefined);
    assert.ok(options.windowsHide);
    return { stdout: Buffer.from('game-names.exe\0other.exe\0模拟飞行 épreuve.exe\0\0', 'utf16le') };
  }, 'C:\\VKB\\resources'));
  assert.deepEqual(result, [title]);
  await assert.rejects(snapshot(request, 'win32', async () =>
    ({ stdout: Buffer.from('game-names.exe\0模拟飞行', 'utf16le') })), /visible/);
});
