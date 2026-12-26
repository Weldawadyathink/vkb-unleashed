import assert from 'node:assert/strict';
import test from 'node:test';
import { backgroundControls } from '../electron/background.cjs';
import { gameWatches } from '../electron/game-processes.cjs';

function setup(platform, broken = false) {
  const calls = [], menu = new Map();
  let tray, busy = false, minimized = false, closed = false;
  const window = {
    isDestroyed: () => closed, isFullScreen: () => false, isMinimized: () => minimized,
    show: () => calls.push('show'), hide: () => calls.push('hide'), focus: () => calls.push('focus'),
    restore: () => { minimized = false; calls.push('restore'); },
    minimize: () => { minimized = true; calls.push('minimize'); },
  };
  const controls = backgroundControls({
    platform, window: () => window, blocked: () => busy, menu: items => items,
    applicationMenu: () => ({ getMenuItemById: key => menu.get(key) }),
    makeTray() {
      if (broken) throw new Error('No tray');
      tray = {
        on: (name, fn) => { tray[name] = fn; },
        setToolTip: tip => { tray.tip = tip; },
        setContextMenu: items => { tray.commands = items.filter(item => item.id).map(item => item.id); },
        destroy: () => { tray.destroyed = true; }, isDestroyed: () => tray.destroyed,
      };
      return tray;
    },
    stopLink: () => calls.push('stop link'), stopGames: () => calls.push('stop games'),
  });
  for (const item of controls.items()) menu.set(item.id, item);
  return { calls, controls, tray: () => tray, command: key => menu.get('session-' + key),
    busy: () => { busy = true; }, close: () => { closed = true; } };
}

for (const platform of ['darwin', 'win32', 'linux']) test('session controls track game detection and links on ' + platform, () => {
  const { calls, controls, tray, command, busy } = setup(platform);
  assert.equal(command('background').enabled, false);
  assert.equal(controls.background(), false);
  assert.equal(tray(), undefined);
  controls.games(2);
  const icon = tray();
  assert.match(icon.tip, /2 controllers/);
  assert.equal(command('background').enabled, true);
  assert.equal(command('stop-games').enabled, true);
  assert.equal(command('stop-link').enabled, false);
  assert.equal(controls.background(), true);
  assert.deepEqual(calls, [platform === 'linux' ? 'minimize' : 'hide']);
  controls.link(true);
  assert.equal(icon, tray());
  controls.attention(true);
  assert.match(icon.tip, /Review needed/);
  controls.attention(false);
  assert.doesNotMatch(icon.tip, /Review needed/);
  assert.deepEqual(icon.commands, ['session-show', 'session-stop-games', 'session-stop-link']);
  if (platform === 'darwin') assert.equal(icon.click, undefined);
  else assert.equal(icon.click, controls.show);
  command('stop-games').click();
  assert.equal(calls.at(-1), 'stop games');
  assert.ok(calls.includes('show'));
  if (platform === 'linux') assert.ok(calls.includes('restore'));
  controls.games(0);
  assert.equal(command('stop-games').enabled, false);
  assert.deepEqual(icon.commands, ['session-show', 'session-stop-link']);
  command('stop-games').click();
  assert.equal(calls.filter(v => v === 'stop games').length, 1);
  command('stop-link').click();
  assert.equal(calls.at(-1), 'stop link');
  busy();
  assert.equal(controls.background(), false);
  controls.link(false);
  assert.equal(icon.destroyed, true);
  assert.equal(command('background').enabled, false);
});

test('a hidden window comes back if detection stops or a link fails, except after closing', () => {
  const { calls, controls, close } = setup('win32');
  controls.games(1);
  controls.background();
  controls.games(0);
  assert.deepEqual(calls, ['hide', 'show', 'focus']);
  controls.link(true);
  controls.background();
  close();
  controls.clear();
  assert.equal(calls.at(-1), 'hide');
});

test('a failed tray creation leaves a window accessible from the task switcher', () => {
  const { controls, calls } = setup('win32', true);
  controls.games(1);
  assert.equal(controls.background(), true);
  assert.deepEqual(calls, ['minimize']);
  controls.clear();
  assert.equal(controls.background(), false);
});

test('tray stop cancels all game watchers and a pending process scan cannot apply a stale result', async () => {
  const events = [], count = [];
  const event = { senderFrame: { send: (...args) => events.push(args) } };
  let finish, pending;
  const watches = gameWatches(() => true, {
    scan: () => new Promise(resolve => { finish = resolve; }),
    schedule: tick => { pending = tick; return 1; }, cancel: () => {}, count: n => count.push(n),
  });
  watches.watch(event, 1, ['a.exe']);
  watches.watch(event, 2, ['b.exe']);
  const scan = pending();
  watches.pause();
  finish(new Set(['a.exe']));
  await scan;
  assert.deepEqual(count, [1, 2, 0]);
  assert.deepEqual(events, [['games:paused', 1], ['games:paused', 2]]);
  watches.pause();
  assert.equal(events.length, 2);
});
