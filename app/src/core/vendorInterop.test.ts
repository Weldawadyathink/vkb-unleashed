import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { vendorClassic, vendorExtended } from '../../tests/vendorProfiles';
import { cfgEncrypt, loadBlockFile, withFixedCrc } from './block';
import { setButton } from './chart';
import { setCurveShape } from './curve';
import { quickAxes } from './quickSetup';
import { changesByArea } from './draft';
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
  expect(changesByArea(demoBlock().slice(0, size), b)).toEqual([
    { name: 'Folding trigger', start: 0x31c, offsets: [0x31c, 0x322] },
    { name: 'Brake lever', start: 0x328, offsets: [0x329] },
  ]);
  const file = cfgEncrypt(b);
  expect(createHash('sha256').update(file).digest('hex')).toBe(expected);
  const imported = loadBlockFile(file);
  expect(imported).toEqual(withFixedCrc(b));
  return imported;
}

it('reproduces both Classic exports by VKBDevCfg 0.94.52', () => {
  const imported = simulateSave(vendorClassic.size, vendorClassic.before);

  // VKBDevCfg loaded this edit into the GUI and saved it to a second file.
  setLogicalButton(imported, 9, 61);
  expect(createHash('sha256').update(cfgEncrypt(imported)).digest('hex'))
    .toBe(vendorClassic.after);
});

it.each(vendorExtended)('reproduces both $name exports including button and axis edits', ({ size, before, after }) => {
  const source = simulateSave(size, before);
  const draft = source.slice();
  setButton(draft, source, 36, 0, 62);
  setButton(draft, source, 3, 0, 63);
  const y = quickAxes(draft).find(a => a.n === 1)!;
  y.invert.write(draft, 1);
  y.low!.write(draft, 1.8);
  setCurveShape(draft, y.info.sensor, 35);
  expect(createHash('sha256').update(cfgEncrypt(draft)).digest('hex'))
    .toBe(after);
});
