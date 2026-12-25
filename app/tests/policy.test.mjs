import test from 'node:test';
import assert from 'node:assert/strict';
import policy from '../electron/policy.cjs';
const { assetPath, hidOptions, isStudio, processNames, validRequest } = policy;

test('only the local app can load packaged assets', () => {
  assert.equal(assetPath('vkb://studio/?demo'), 'index.html');
  assert.equal(assetPath('vkb://studio/assets/index-Ab894.js'), 'assets/index-Ab894.js');
  for (const url of ['vkb://studio/../main.cjs', 'vkb://studio/assets/%2e%2e%2felectron/main.cjs',
    'file:///etc/passwd', 'https://studio/', 'vkb://studio.evil/', 'vkb://studio/@fs/home', 'vkb://studio/assets/..%5Cx.js']) {
    assert.equal(assetPath(url), undefined);
  }
  assert.equal(isStudio('vkb://user@studio/'), false);
  assert.equal(isStudio('vkb://studio:1337/'), false);
  assert.equal(isStudio('vkb://studio'), true);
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
