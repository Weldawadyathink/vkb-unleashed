'use strict';

const { mkdir, readFile, rename, stat, writeFile } = require('node:fs/promises');
const path = require('node:path');

const REPO = 'https://github.com/Weldawadyathink/vkb-unleashed';
const FEED = 'https://api.github.com/repos/Weldawadyathink/vkb-unleashed/releases?per_page=30';
const DAY = 86_400_000;
const MAX_FEED = 2 * 1024 * 1024;
const MAX_ARCHIVE = 512 * 1024 * 1024;
const VERSION = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/;
const validVersion = value => typeof value === 'string' && VERSION.test(value);

function compare(a, b) {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

function buildTarget(platform, arch, translated = false, exe = '') {
  const os = { darwin: 'macos', linux: 'linux', win32: 'windows' }[platform];
  if (typeof os !== 'string' || !['arm64', 'x64'].includes(arch)) throw new Error('Unsupported desktop build.');
  const native = translated && arch === 'x64' && platform !== 'linux';
  const cpu = native ? 'arm64' : arch;
  const deb = platform === 'linux' && exe === '/opt/vkb-unleashed/vkb-unleashed';
  const suffix = os + '-' + cpu + (deb ? '.deb' : os === 'linux' ? '.tar.gz' : '.zip');
  return { os, cpu, native, suffix };
}

// Download locations are constructed from our own release convention. No URL
// from a release description, redirect or renderer is used to open a browser.
function assetFor(target, version, preview, size, digest) {
  if (!validVersion(version) || typeof preview !== 'boolean' ||
      !Number.isSafeInteger(size) || size < 1 || size > MAX_ARCHIVE ||
      typeof digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(digest)) return;
  const name = 'VKB-Unleashed-' + version + '-' + target.suffix;
  return { version, preview, size, digest, name,
    notes: REPO + '/releases/tag/v' + version,
    url: REPO + '/releases/download/v' + version + '/' + name };
}

function latestRelease(feed, target, includePreviews) {
  if (!Array.isArray(feed) || feed.length > 30) throw new Error('Unexpected release list.');
  let latest;
  for (const release of feed) {
    if (release?.draft !== false || typeof release.prerelease !== 'boolean' || (!includePreviews && release.prerelease) ||
        typeof release.tag_name !== 'string' || !release.tag_name.startsWith('v')) continue;
    const version = release.tag_name.slice(1);
    if (!validVersion(version) || latest && compare(version, latest.version) <= 0) continue;
    latest = { version, preview: release.prerelease };
    for (const file of Array.isArray(release.assets) ? release.assets : []) {
      if (file?.state !== 'uploaded') continue;
      const asset = assetFor(target, version, release.prerelease, file.size, file.digest);
      if (asset && asset.name === file.name && asset.url === file.browser_download_url) {
        latest.asset = asset;
        break;
      }
    }
  }
  return latest;
}

async function fetchFeed(request) {
  const res = await request(FEED, {
    method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(15000),
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'VKB-Unleashed' },
  });
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > MAX_FEED) {
    await res.body?.cancel().catch(() => {});
    throw new Error('Release request failed.');
  }
  const text = new TextDecoder();
  const reader = res.body.getReader();
  let body = '', total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(body + text.decode());
      total += value.byteLength;
      if (total > MAX_FEED) throw new Error('Release list is too large.');
      body += text.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function readPrefs(file) {
  try {
    if ((await stat(file)).size <= 4096) return JSON.parse(await readFile(file, 'utf8'));
  } catch { /* Missing or unreadable preferences always start offline. */ }
}

async function savePrefs(file, prefs) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  await writeFile(tmp, JSON.stringify(prefs), { mode: 0o600 });
  await rename(tmp, file);
}

/** One per app instance. Only settings and a compact last check survive restart.
 * Revalidate cached metadata against GitHub before using it for a download. */
async function createUpdates({ dir, version, target, request, notify, now = Date.now }) {
  if (!validVersion(version)) throw new Error('Invalid app version.');
  const file = path.join(dir, 'app-updates.json');
  const old = await readPrefs(file);
  const prefs = {
    automatic: old?.automatic === true,
    previews: old?.previews !== false,
    lastAttempt: Number.isSafeInteger(old?.lastAttempt) && old.lastAttempt > 0 && old.lastAttempt <= now() ? old.lastAttempt : 0,
    checked: Number.isSafeInteger(old?.checked) && old.checked > 0 && old.checked <= now() ? old.checked : 0,
  };
  let latest, fresh = false, checking, writing, error = '';
  const saved = old?.latest;
  if (prefs.checked && old.target === target.suffix && validVersion(saved?.version) &&
      typeof saved.preview === 'boolean' && (prefs.previews || !saved.preview)) {
    latest = { version: saved.version, preview: saved.preview,
      asset: assetFor(target, saved.version, saved.preview, saved.size, saved.digest) };
  } else if (old?.target !== target.suffix) {
    prefs.lastAttempt = prefs.checked = 0;
  }
  const available = () => !!latest && (compare(latest.version, version) > 0 || target.native && latest.version === version);
  function state() {
    return { version, target, ...prefs, checking: !!checking, error, available: available(),
      latest: latest && { version: latest.version, preview: latest.preview, name: latest.asset?.name,
        size: latest.asset?.size, digest: latest.asset?.digest } };
  }
  const publish = () => notify(state());
  async function persist() {
    const data = { ...prefs, target: target.suffix, latest: latest && {
      version: latest.version, preview: latest.preview, size: latest.asset?.size, digest: latest.asset?.digest } };
    writing = Promise.resolve(writing).then(() => savePrefs(file, data)).catch(() => {
      error = 'Couldn’t save update settings on this computer.';
    });
    await writing;
  }
  async function configure(automatic, previews) {
    if (typeof automatic !== 'boolean' || typeof previews !== 'boolean' || checking) throw new Error('Invalid update setting.');
    if (previews !== prefs.previews) {
      latest = undefined; fresh = false;
      prefs.checked = prefs.lastAttempt = 0;
    }
    prefs.automatic = automatic;
    prefs.previews = previews;
    error = '';
    await persist();
    publish();
    return state();
  }
  async function check() {
    if (checking) return checking;
    const task = async () => {
      error = ''; prefs.lastAttempt = now();
      try {
        latest = latestRelease(await fetchFeed(request), target, prefs.previews);
        prefs.checked = now(); fresh = true;
      } catch {
        fresh = false;
        error = 'Couldn’t check GitHub. Check your connection or try again later.';
      }
      await persist();
      checking = undefined;
      publish();
      return state();
    };
    checking = Promise.resolve().then(task);
    publish();
    return checking;
  }
  return {
    state, check, configure,
    due: () => prefs.automatic && !checking && (!prefs.lastAttempt || now() - prefs.lastAttempt >= DAY),
    notes() { return latest ? REPO + '/releases/tag/v' + latest.version : REPO + '/releases'; },
    async downloadAsset() {
      if (checking || !available() || !latest.asset) throw new Error('Check for updates first.');
      const { name, digest, size } = latest.asset;
      if (!fresh || now() - prefs.checked >= DAY) {
        await check();
        if (error || !available() || latest.asset?.name !== name || latest.asset.digest !== digest || latest.asset.size !== size)
          throw new Error('The release changed or could not be verified. Check the update again.');
      }
      return latest.asset;
    },
  };
}

module.exports = { buildTarget, createUpdates, fetchFeed, latestRelease, FEED, MAX_ARCHIVE };
