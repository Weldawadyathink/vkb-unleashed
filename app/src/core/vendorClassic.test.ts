import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { cfgEncrypt, CLASSIC_SIZE, loadBlockFile, withFixedCrc } from './block';
import { gripControls } from './grip';
import { demoBlock } from './mock';
import { setLogicalButton } from './schema';

it('matches the Classic file VKBDevCfg 0.94.52 saved after reading the synthetic controller', () => {
  // See docs/FORMATS.md. The digest is from the vendor GUI export, independent
  // of this encoder. Only the generated controller state is needed as input.
  const b = demoBlock().slice(0, CLASSIC_SIZE);
  for (const name of ['trigger', 'brake'] as const) {
    const control = gripControls(b, name);
    expect(control.enable.read(b)).toBe(0);
    for (const threshold of control.thresholds) {
      expect(threshold.read(b)).toBe(0);
      threshold.write(b, 1);
    }
  }
  const file = cfgEncrypt(b);
  expect(createHash('sha256').update(file).digest('hex')).toBe('81f147c1492c7e49c9739ec00658dbe7c1906eaa577275ff7cfbdd8c9b8e9307');
  const imported = loadBlockFile(file);
  expect(imported).toEqual(withFixedCrc(b));

  // VKBDevCfg loaded this edit into the GUI and saved it to a second file.
  setLogicalButton(imported, 9, 61);
  expect(createHash('sha256').update(cfgEncrypt(imported)).digest('hex'))
    .toBe('0eabe0dd5ba51e24de45473cf3648c65ab1211350a5e940a2cb05ea8108d7603');
});
