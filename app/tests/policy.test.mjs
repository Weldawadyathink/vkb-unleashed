import test from 'node:test';
import assert from 'node:assert/strict';
import policy from '../electron/policy.cjs';
const { assetPath, hidOptions, isUnleashed, processNames, validRequest } = policy;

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
  assert.deepEqual([...processNames('"DCS.exe","1054","Console","1","1,892 K"\r\n', 'win32')], ['dcs.exe']);
  assert.deepEqual([...processNames('  /Applications/X-Plane 12.app/Contents/MacOS/X-Plane\n', 'darwin')], ['x-plane']);
  assert.deepEqual([...processNames('/usr/bin/Steam\n/home/u/game client\n', 'linux')], ['steam', 'game client']);
  assert.ok(validRequest(['War Thunder', 'FlightSimulator.exe']));
  for (const invalid of [null, 'name', [null], ['../test'], ['\n'], [''], Array(65).fill('game')]) {
    assert.equal(validRequest(invalid), false);
  }
});
