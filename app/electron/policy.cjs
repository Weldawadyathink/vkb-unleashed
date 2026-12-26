'use strict';

const HOME = 'vkb://unleashed/';
const VENDOR = 0x231d;
const REPO = 'https://github.com/Weldawadyathink/vkb-unleashed';
const LINKS = new Set([
  REPO, REPO + '/releases', REPO + '/issues', REPO + '/tree/master/docs',
  REPO + '/blob/master/docs/MOBIFLIGHT.md',
  'https://vkbsimcontrollers.com/pages/downloads', 'https://weldawadyathink.github.io/vkb-unleashed/guide/guide.html',
]);

function isUnleashed(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'vkb:' && u.host === 'unleashed' && !u.username && !u.password;
  } catch { return false; }
}

function assetPath(url) {
  if (!isUnleashed(url)) return;
  const path = new URL(url).pathname;
  if (path === '/' || path === '/index.html') return 'index.html';
  if (path === '/mark.svg' || path === '/licenses.txt') return path.slice(1);
  if (/^\/assets\/[a-z0-9_.-]+\.(?:css|js|woff2|png|svg|webp)$/i.test(path)) return path.slice(1);
}

function hidOptions(devices) {
  const seen = new Set();
  return devices.filter(d => {
    if (d.vendorId !== VENDOR || !d.deviceId || seen.has(d.deviceId)) return false;
    seen.add(d.deviceId);
    return true;
  }).map((d, i) => ({
    id: d.deviceId, product: d.productId,
    label: `${i + 1}. ${(d.name || 'VKB controller').replace(/[\x00-\x1f&]/g, '').trim().slice(0, 80)}  (${d.productId.toString(16).padStart(4, '0')})`,
  }));
}

function processNames(output, platform) {
  const found = new Set();
  if (platform === 'win32') {
    // Require a complete UTF-16LE list with an extra NUL. A truncated read
    // cannot count as evidence that a running game has closed.
    if (!Buffer.isBuffer(output) || output.length % 2) return found;
    const list = output.toString('utf16le');
    if (!list.endsWith('\0\0')) return found;
    for (const name of list.slice(0, -2).split('\0')) {
      if (!name || name.includes('/') || name.includes('\\')) return new Set();
      if (validRequest([name])) found.add(name.toLowerCase());
    }
  } else for (const line of output.split(/\r?\n/)) {
    const name = line.trim().split('/').pop();
    if (name && name !== '-') found.add(name.toLowerCase());
  }
  return found;
}

function validRequest(request) {
  return Array.isArray(request) && request.length <= 64 &&
    request.every(s => typeof s === 'string' && s.length > 0 && s.length <= 128 &&
      !/[\\/:\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(s) && s === s.trim() && s !== '.' && s !== '..');
}

module.exports = { HOME, VENDOR, LINKS, isUnleashed, assetPath, hidOptions, processNames, validRequest };
