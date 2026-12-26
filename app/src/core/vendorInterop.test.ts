import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { BLOCK_SIZE, cfgEncrypt, CLASSIC_SIZE, loadBlockFile, withFixedCrc } from './block';
import { setButton } from './chart';
import { setCurveShape } from './curve';
import { quickAxes } from './quickSetup';
import { gripControls } from './grip';
import { demoBlock } from './mock';
import { setLogicalButton } from './schema';

function simulateSave(size: number, expected: string) {
  // See docs/FORMATS.md. The digest is from the vendor GUI export, independent
  // of this encoder. Only the generated controller state is needed as input.
  const b = demoBlock().slice(0, size);
  for (const name of ['trigger', 'brake'] as const) {
    const control = gripControls(b, name);
    expect(control.enable.read(b)).toBe(0);
    for (const threshold of control.thresholds) {
      expect(threshold.read(b)).toBe(0);
      threshold.write(b, 1);
    }
  }
  const file = cfgEncrypt(b);
  expect(createHash('sha256').update(file).digest('hex')).toBe(expected);
  const imported = loadBlockFile(file);
  expect(imported).toEqual(withFixedCrc(b));
  return imported;
}

it('reproduces both Classic exports by VKBDevCfg 0.94.52', () => {
  const imported = simulateSave(CLASSIC_SIZE, '81f147c1492c7e49c9739ec00658dbe7c1906eaa577275ff7cfbdd8c9b8e9307');

  // VKBDevCfg loaded this edit into the GUI and saved it to a second file.
  setLogicalButton(imported, 9, 61);
  expect(createHash('sha256').update(cfgEncrypt(imported)).digest('hex'))
    .toBe('0eabe0dd5ba51e24de45473cf3648c65ab1211350a5e940a2cb05ea8108d7603');
});

it('reproduces both XT2 exports including the rapid trigger, spring switch, direction, deadzone and curve edits', () => {
  const source = simulateSave(BLOCK_SIZE, '178a54db9af02cba486e77e27726929657ccd0d4c5b6180f5e317204ff66bbd7');
  const draft = source.slice();
  setButton(draft, source, 36, 0, 62);
  setButton(draft, source, 3, 0, 63);
  const y = quickAxes(draft).find(a => a.n === 1)!;
  y.invert.write(draft, 1);
  y.low!.write(draft, 1.8);
  setCurveShape(draft, y.info.sensor, 35);
  expect(createHash('sha256').update(cfgEncrypt(draft)).digest('hex'))
    .toBe('00135719a42a8e7a2182cf0f16bc59db8a1df5524142e4b84264c1233b3f675e');
});
