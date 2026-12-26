import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { EventEmitter, once } from 'node:events';
import path from 'node:path';
import { tmpdir } from 'node:os';
import updates from '../electron/updates.cjs';
import archive from '../electron/update-download.cjs';

const { buildTarget, latestRelease, createUpdates, fetchFeed, FEED } = updates;
const { allowedRequest, downloadArchive } = archive;
const repo = 'https://github.com/Weldawadyathink/vkb-unleashed';
const content = Buffer.from('verified archive for an offline unit test');
const digest = 'sha256:' + createHash('sha256').update(content).digest('hex');
const target = buildTarget('darwin', 'arm64');
const release = (version, prerelease = true, suffix = target.suffix) => {
  const name = 'VKB-Unleashed-' + version + '-' + suffix;
  return { draft: false, prerelease, tag_name: 'v' + version,
    assets: [{ state: 'uploaded', name, size: content.length, digest,
      browser_download_url: repo + '/releases/download/v' + version + '/' + name }] };
};
const dirFor = async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'vkb-unleashed-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
};

test('finds exact release files for six platforms and the native CPU under translation', () => {
  for (const [key, suffix] of [['darwin', 'macos'], ['win32', 'windows'], ['linux', 'linux']]) {
    for (const cpu of ['x64', 'arm64']) {
      const build = buildTarget(key, cpu);
      assert.equal(build.suffix, suffix + '-' + cpu + (key === 'linux' ? '.tar.gz' : '.zip'));
      const preview = release('0.4.0', true, build.suffix);
      assert.equal(latestRelease([preview], build, true).asset.digest, digest);
      assert.equal(latestRelease([preview], build, false), undefined);
    }
  }
  assert.equal(buildTarget('darwin', 'x64', true).suffix, 'macos-arm64.zip');
  assert.equal(buildTarget('win32', 'x64', true).suffix, 'windows-arm64.zip');
  assert.throws(() => buildTarget('darwin', 'ia32'));
  assert.throws(() => buildTarget('aix', 'x64'));
});

test('installed Debian builds match release assets by their own package format and CPU', () => {
  for (const cpu of ['x64', 'arm64']) {
    const deb = buildTarget('linux', cpu, false, '/opt/vkb-unleashed/vkb-unleashed');
    const portable = buildTarget('linux', cpu, false, '/home/user/Downloads/vkb-unleashed');
    const pkg = release('0.15.0', true, 'linux-' + cpu + '.deb');
    const bin = release('0.15.0', true, 'linux-' + cpu + '.tar.gz');
    const feed = [{ ...pkg, assets: [...bin.assets, ...pkg.assets] }];
    assert.equal(latestRelease(feed, deb, true).asset.name, pkg.assets[0].name);
    assert.equal(latestRelease(feed, portable, true).asset.name, bin.assets[0].name);
    assert.equal(latestRelease([bin], deb, true).asset, undefined);
    assert.equal(allowedRequest(pkg.assets[0].browser_download_url), true);
    assert.equal(allowedRequest(pkg.assets[0].browser_download_url.replace('linux-', 'windows-')), false);
    assert.equal(allowedRequest(pkg.assets[0].browser_download_url + '.exe'), false);
  }
});

test('compares numeric versions and ignores drafts and unrelated tags', () => {
  const feed = [release('0.9.8', false), release('0.10.2'), release('0.10.12'), release('0.10.9'),
    { ...release('5.0.0'), draft: true }, ...['1.1', '0.12.3-rc1', '99.03.3', '../', '1.1.0?'].map(k => release(k))];
  assert.equal(latestRelease(feed, target, true).version, '0.10.12');
  assert.equal(latestRelease(feed, target, false).version, '0.9.8');
  assert.throws(() => latestRelease({}, target, true));
});

test('never picks an older build or foreign URL when the latest archive is missing or malformed', () => {
  for (const changes of [{ browser_download_url: 'https://evil.invalid/file.zip' }, { name: 'untrusted.zip' },
    { digest: 'sha256:bad' }, { size: 2 ** 31 }, { size: -1 }, { state: 'new' }]) {
    const broken = release('1.2.0');
    Object.assign(broken.assets[0], changes);
    const latest = latestRelease([release('1.1.9'), broken], target, true);
    assert.equal(latest.version, '1.2.0');
    assert.equal(latest.asset, undefined);
  }
  assert.equal(latestRelease([release('1.2.0', true, 'macos-x64.zip')], target, true).asset, undefined);
  for (const url of ['file:///tmp/app', 'https://github.com/lookalike', 'http://release-assets.githubusercontent.com/file',
    'https://release-assets.githubusercontent.com.evil.invalid/file', 'https://a@objects.githubusercontent.com/file',
    'https://objects.githubusercontent.com:8443/file', FEED + '&token=not-real']) assert.equal(allowedRequest(url), false);
  for (const url of [FEED, 'https://release-assets.githubusercontent.com/package', release('1.2.0').assets[0].browser_download_url])
    assert.equal(allowedRequest(url), true);
});

test('checks only once per day after opt-in, coalesces clicks and persists without contacting GitHub on open', async t => {
  const dir = await dirFor(t);
  let now = 1800000000000, requests = 0;
  const changes = [], opts = { dir, version: '0.3.0', target, now: () => now,
    notify: s => changes.push(s), request: async (url, options) => {
      requests++;
      assert.equal(url, FEED);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      return Response.json([release('0.4.0')]);
    } };
  const u = await createUpdates(opts);
  assert.equal(u.due(), false);
  assert.equal(requests, 0);
  await assert.rejects(u.configure('yes', true));
  await u.configure(true, true);
  assert.equal(u.due(), true);
  await Promise.all([u.check(), u.check()]);
  assert.equal(requests, 1);
  assert.equal(u.due(), false);
  assert.equal(u.state().available, true);
  assert.equal(changes.some(s => s.checking), true);
  assert.equal(changes.at(-1).checking, false);
  assert.equal(u.notes(), repo + '/releases/tag/v0.4.0');
  const again = await createUpdates(opts);
  assert.equal(again.state().available, true);
  assert.equal(requests, 1);
  now += 86399999;
  assert.equal(again.due(), false);
  now++;
  assert.equal(again.due(), true);
  await again.configure(true, false);
  assert.equal(again.state().available, false);
  await again.check();
  assert.equal(again.state().latest, undefined);
  await again.configure(false, false);
  now += 2 * 86400000;
  assert.equal(again.due(), false);
  const restored = await createUpdates(opts);
  assert.equal(restored.state().automatic, false);
  assert.equal(restored.state().previews, false);
  assert.equal(requests, 2);
});

test('refetches a cached asset before downloading and requires review if the release changes', async t => {
  const dir = await dirFor(t);
  let feed = [release('1.0.0')];
  const opts = { dir, target, version: '0.3.0', notify() {}, request: async () => Response.json(feed) };
  const u = await createUpdates(opts);
  await u.check();
  assert.equal((await u.downloadAsset()).digest, digest);
  const restored = await createUpdates(opts);
  feed = [release('1.1.0')];
  await assert.rejects(restored.downloadAsset(), /changed/);
  assert.equal((await restored.downloadAsset()).version, '1.1.0');
  const older = await createUpdates({ ...opts, version: '2.0.0' });
  await assert.rejects(older.downloadAsset());
  const translated = await createUpdates({ ...opts, target: buildTarget('darwin', 'x64', true), version: '1.1.0' });
  assert.equal(translated.state().available, true);
  const other = await createUpdates({ ...opts, target: buildTarget('linux', 'arm64') });
  assert.equal(other.state().available, false);
});

test('fails offline without scheduling a tight retry or exposing a network error to the renderer', async t => {
  const dir = await dirFor(t);
  await writeFile(path.join(dir, 'app-updates.json'), '{not JSON');
  const u = await createUpdates({ dir, target, version: '1.1.0', notify() {},
    request: async () => { throw new Error('local sensitive network info'); } });
  assert.equal(u.due(), false);
  await u.configure(true, true);
  await u.check();
  assert.match(u.state().error, /check GitHub/);
  assert.doesNotMatch(u.state().error, /sensitive/);
  assert.equal(u.due(), false);
  assert.equal(u.state().checked, 0);
  await assert.rejects(fetchFeed(async () => new Response('x'.repeat(2 ** 21 + 1))), /large/);
  await assert.rejects(fetchFeed(async () => new Response('{}', { status: 403 })));
});

class Session extends EventEmitter {
  constructor(bytes, mode) { super(); this.bytes = bytes; this.mode = mode; }
  downloadURL(url) {
    const { bytes, mode } = this;
    const item = Object.assign(new EventEmitter(), {
      getURLChain: () => [url, mode === 'foreign' ? 'https://invalid' : 'https://release-assets.githubusercontent.com/x'],
      setSavePath: destination => { this.destination = destination; },
      getReceivedBytes: () => 0,
      getTotalBytes: () => mode === 'oversize' ? bytes.length * 10 : bytes.length,
      cancel: () => { this.cancelled = true; },
    });
    this.emit('will-download', { preventDefault() {} }, item);
    if (mode === 'stalled') { this.emit('started'); return; }
    if (mode === 'foreign' || this.cancelled) return;
    void writeFile(this.destination, bytes).then(() => item.emit('done', {}, mode === 'fail' ? 'interrupted' : 'completed'));
  }
}
const asset = latestRelease([release('1.2.3')], target, true).asset;

test('streams and verifies the selected archive in a fresh directory, without running it', async t => {
  const dir = await dirFor(t), statuses = [];
  const result = await downloadArchive(new Session(content), dir, asset, v => statuses.push(v), new AbortController().signal);
  assert.equal(path.basename(result), asset.name);
  assert.deepEqual(await readFile(result), content);
  assert.deepEqual(statuses, [0, 'verifying']);
});

test('removes bad, interrupted and cancelled downloads and rejects path substitution', async t => {
  const dir = await dirFor(t);
  for (const mode of ['oversize', 'foreign', 'fail', 'corrupt']) {
    const fake = new Session(mode === 'corrupt' ? Buffer.alloc(content.length) : content, mode);
    await assert.rejects(downloadArchive(fake, dir, asset, () => {}, new AbortController().signal));
    assert.deepEqual(await readdir(dir), []);
  }
  const fake = new Session(content, 'stalled');
  const controller = new AbortController();
  const started = once(fake, 'started');
  const pending = downloadArchive(fake, dir, asset, () => {}, controller.signal);
  await started;
  controller.abort();
  await assert.rejects(pending, /cancelled/);
  assert.equal(fake.cancelled, true);
  assert.deepEqual(await readdir(dir), []);
  await assert.rejects(downloadArchive(fake, dir, { ...asset, name: '../substitute' }, () => {}, controller.signal));
});

test('declines a late Chromium download after the user cancels before any response', async t => {
  const dir = await dirFor(t);
  const ses = new EventEmitter();
  ses.downloadURL = () => ses.emit('started');
  const controller = new AbortController(), started = once(ses, 'started');
  const pending = downloadArchive(ses, dir, asset, () => {}, controller.signal);
  await started;
  controller.abort();
  await assert.rejects(pending, /cancelled/);
  let blocked = false;
  ses.emit('will-download', { preventDefault() { blocked = true; } }, {});
  assert.ok(blocked);
  assert.deepEqual(await readdir(dir), []);
});

test('always refreshes after a failed manual check and keeps the old archive out of the download queue', async t => {
  const dir = await dirFor(t);
  let online = true, count = 0;
  const u = await createUpdates({ dir, version: '0.2.0', target, notify() {}, request: async () => {
    count++;
    if (!online) throw new Error('offline');
    return Response.json([release('0.4.0')]);
  } });
  await u.check();
  online = false;
  await u.check();
  await assert.rejects(u.downloadAsset(), /verified/);
  assert.equal(count, 3);
  online = true;
  assert.equal((await u.downloadAsset()).version, '0.4.0');
  assert.equal(count, 4);
});
