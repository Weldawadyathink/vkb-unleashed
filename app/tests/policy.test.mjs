import test from 'node:test';
import assert from 'node:assert/strict';
import policy from '../electron/policy.cjs';
const { assetPath, hidOptions, isUnleashed, processNames, validRequest } = policy;

test('opens the definition instructions without allowing arbitrary documentation redirects', () => {
  const link = 'https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/MOBIFLIGHT.md';
  assert.ok(policy.LINKS.has(link));
  assert.ok(!policy.LINKS.has(link + '?q=example'));
  assert.ok(!policy.LINKS.has(link.replace('master', 'other-branch')));
});

test('only the local app can load packaged assets', () => {
  assert.equal(assetPath('vkb://unleashed/?demo'), 'index.html');
  assert.equal(assetPath('vkb://unleashed/assets/index-Ab894.js'), 'assets/index-Ab894.js');
  for (const url of ['vkb://unleashed/../main.cjs', 'vkb://unleashed/assets/%2e%2e%2felectron/main.cjs',
    'file:///etc/passwd', 'https://unleashed/', 'vkb://unleashed.evil/', 'vkb://unleashed/@fs/home', 'vkb://unleashed/assets/..%5Cx.js']) {
    assert.equal(assetPath(url), undefined);
  }
  assert.equal(isUnleashed('vkb://user@unleashed/'), false);
  assert.equal(isUnleashed('vkb://unleashed:1337/'), false);
  assert.equal(isUnleashed('vkb://unleashed'), true);
});

test('native picker filters other USB vendors and duplicate interfaces', () => {
  const first = { deviceId: 'a', vendorId: 0x231d, productId: 0x200, name: 'EVO' };
  const options = hidOptions([first, first, { ...first, deviceId: 'b' }, { ...first, vendorId: 5, deviceId: 'c' }]);
  assert.deepEqual(options.map(o => o.id), ['a', 'b']);
  assert.notEqual(options[0].label, options[1].label);
});

test('game matcher uses executable names and preserves spaces', () => {
  const names = Buffer.from('DCS.exe\0Über 模拟.exe\0\0', 'utf16le');
  assert.deepEqual([...processNames(names, 'win32')], ['dcs.exe', 'über 模拟.exe']);
  for (const bad of [names.subarray(0, -1), names.subarray(0, -2), Buffer.from('DCS.exe\0C:\\foo.exe\0\0', 'utf16le')])
    assert.equal(processNames(bad, 'win32').size, 0);
  assert.deepEqual([...processNames('  /Applications/X-Plane 12.app/Contents/MacOS/X-Plane\n', 'darwin')], ['x-plane']);
  assert.deepEqual([...processNames('/usr/bin/Steam\n/home/u/game client\n', 'linux')], ['steam', 'game client']);
  assert.ok(validRequest(['War Thunder', 'FlightSimulator.exe']));
  for (const invalid of [null, 'name', [null], ['../test'], ['\n'], [''], Array(65).fill('game')]) {
    assert.equal(validRequest(invalid), false);
  }
});

import usb from '../electron/usb-strings.cjs';

test('indexed strings require a VKB grant and a fixed request shape', async () => {
  const allowed = new Set([0x200, 0x911, 0x912, 0x913, 0x915, 0x916, 0x5000]);
  assert.deepEqual(usb.helperArguments(0x200, 'info', allowed), ['0200', 'info']);
  assert.deepEqual(usb.helperArguments(0x200, 'labels', allowed), ['0200', 'labels']);
  for (const pid of [0x911, 0x912, 0x913, 0x915, 0x916, 0x5000, 0x201, '0200', 0, -1, [], NaN, 1.3])
    assert.equal(usb.helperArguments(pid, 'info', allowed), undefined);
  for (const mode of ['-help', 'profile', [], null, 'info\n']) assert.equal(usb.helperArguments(0x200, mode, allowed), undefined);
  await assert.rejects(usb.readStrings('/', allowed, () => false)({}, 0x200, 'info'), /picker/);
  await assert.rejects(usb.readStrings('/', allowed, () => true)({}, 0x201, 'info'), /picker/);
});

test('native string records validate lengths, allowed indices and duplicate entries', () => {
  const record = (n, label) => n + ' ' + Buffer.from(label, 'utf16le').toString('hex');
  const h = 'version 220c\r\n';
  assert.deepEqual(usb.strings(h + record(12, 'XT2') + '\r\n' + record(19, '#0103'), 'info'),
    { version: 0x220c, values: { 12: 'XT2', 19: '#0103' } });
  assert.deepEqual(usb.strings(h + record(7, 'T-Link'), 'info').values, { 7: 'T-Link' });
  assert.deepEqual(usb.strings(h + record(14, 'Mk2'), 'info').values, { 14: 'Mk2' });
  assert.deepEqual(usb.strings(h + record(15, 'MD+'), 'info').values, { 15: 'MD+' });
  const labels = usb.strings(h + record(100, 'B#02 Закрылки\u202E\u0000\t'), 'labels');
  assert.equal(labels.values[100], 'B#02 Закрылки');
  for (const item of ['9 0f', '19 42005', '19 0', '19 -123', record(3, 'X'), record(100, 'X'),
    record(8, 'X') + '\n' + record(8, 'Y')]) assert.throws(() => usb.strings(h + item, 'info'));
  assert.throws(() => usb.strings(h + record(12, 'X'), 'labels'));
});
