import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareRam, readSlot } from '../maintenance';
import { applyToStick, checkStick, connectDemo, preflight, readDevice } from '../session';
import { readMetadata } from '../usbMetadata';
import { createArchive, readArchive } from './backup';
import { axisCount, BLOCK_SIZE, blockCrcOk, cfgEncrypt, CLASSIC_SIZE, descriptorSize, formatName, looksLikeBlock,
  hatCount, loadBlockFile, profileBaseName, profileSizes, withFixedCrc, writeRefusal, XT_SIZE } from './block';
import { copyCurve, curveSlot, curveState, setCurveShape, setGain } from './curve';
import { importSettings } from './draft';
import { ledCount } from './lighting';
import { demoBlock, MockStick } from './mock';
import { hasExtension, owners, physicalOf, physicalSettings } from './physical';
import { Stick } from './protocol';
import { deviceReport } from './report';
import { changedAssignments, reviewIssues } from './review';
import { planRebuild, rebuildRefusal } from './rebuild';
import { profileDifferences } from './profileDifferences';
import { composeSections } from './sections';
import { wiring } from './wiring';
import { twoEncoders } from './gladiator';
import { stickModel } from './identity';

const short = (size: number) => {
  const b = demoBlock().slice(0, size);
  if (size === CLASSIC_SIZE) {
    b.set([0x31, 0x97, 0x0f, 0xff]); // variable first word in 1.x files
    b.set([0x08, 0x18], 8);
  }
  return withFixedCrc(b);
};
const noop = () => {};

describe.each(profileSizes)('NJoy32 profile with %i bytes', size => {
  it('uses the native file length, verifies the CRC, preserves opaque bytes and refuses mismatched imports', async () => {
    const b = short(size);
    expect(descriptorSize(formatName(size))).toBe(size);
    const encoded = cfgEncrypt(b);
    expect(encoded.length).toBe(size);
    expect(loadBlockFile(encoded)).toEqual(b);
    expect(loadBlockFile(b)).toEqual(b);
    encoded[size - 1] ^= 0x10;
    expect(() => loadBlockFile(encoded)).toThrow(/checksum/);
    const zip = await createArchive({ profiles: new Map([[0, b]]), name: 'Test', created: new Date().toISOString(),
      simulated: true, inventory: false, productId: 0x200 });
    const restored = await readArchive(new Blob([zip.slice()]));
    expect(restored.profiles.get(0)).toEqual(b);
    for (const other of profileSizes) if (other !== size) {
      expect(writeRefusal(b, short(other))).toMatch(/bytes/);
      expect(() => importSettings(b, short(other), 'preserve')).toThrow(/bytes/);
      expect(() => composeSections(b, short(other), 255)).toThrow(/bytes/);
    }
  });

  it('limits reports and edits to available fields and keeps calibration intact', () => {
    const b = short(size), next = b.slice();
    expect(hasExtension(b)).toBe(size === BLOCK_SIZE);
    expect(ledCount(b)).toBe(size === CLASSIC_SIZE ? 12 : 52);
    expect(hatCount(b)).toBe(size === CLASSIC_SIZE ? 2 : 4);
    if (size === CLASSIC_SIZE) {
      expect(() => copyCurve(next, 0, 3)).toThrow(/fixed/);
      expect(() => curveSlot(next, 8)).toThrow();
    }
    const sensor = size === CLASSIC_SIZE ? 7 : 0;
    expect(curveSlot(b, sensor)).toBe(sensor);
    setCurveShape(next, sensor, -24);
    next[0x80] ^= 8;
    next[0x21e] ^= 4;
    const edited = importSettings(b, next, ['axes', 'buttons']);
    expect(blockCrcOk(edited)).toBe(true);
    expect(edited[0x80]).toBe(b[0x80]);
    expect(edited[0x21e]).toBe(next[0x21e]);
    expect(edited[size - 1]).toBe(b[size - 1]);
    expect(reviewIssues(b, edited)).toEqual([]);
    const report = deviceReport('Test', edited, b, wiring(b, 0x200));
    expect(report.buttons).toHaveLength(128);
    expect(report.logic).toHaveLength(size === CLASSIC_SIZE ? 0 : 30);
    expect(report.axes).toHaveLength(axisCount(b));
  });
});

describe.each([CLASSIC_SIZE, XT_SIZE])('legacy transport with %i bytes', size => {
  it('honours the profile length across read, write, restart and reread', async () => {
    const s = await connectDemo(false, short(size));
    const t = s.transport as MockStick;
    await readMetadata(s, 'info');
    expect(s.capability?.generation).toBe(formatName(size));
    expect((await checkStick(s)).stored).toEqual(s.original);
    expect(await compareRam(s)).toEqual(s.original);
    const edited = s.original.slice(); edited[0x21e] ^= 2;
    const saved = await applyToStick(s, edited, noop);
    expect(t.writes).toBe(1);
    expect(saved).toEqual(withFixedCrc(edited));
    expect(t.flash.length).toBe(size);
    expect((await checkStick(s)).stored).toEqual(saved);
  });

  it('blocks mismatched generations, XT2 commands and automatic switching before a write', async () => {
    const s = await connectDemo(false, short(size));
    const t = s.transport as MockStick;
    const next = s.original.slice(); next[0x21e] ^= 2;
    await expect(new Stick(t, size).writeBlock(t.token, demoBlock())).rejects.toThrow(/Invalid block/);
    await expect(applyToStick(s, next, noop, undefined, { confirmGame: async () => true })).rejects.toThrow(/Automatic/);
    await expect(applyToStick(s, next, noop, undefined, { mask: 8 })).rejects.toThrow(/XT2/);
    expect(() => readSlot(s, 2)).toThrow(/unavailable/);
    await readMetadata(s, 'info');
    s.capability = { ...s.capability!, generation: 'XT2' };
    await expect(preflight(s)).rejects.toThrow(/disagree/);
    expect(t.writes).toBe(0);
    expect(t.commands).toEqual([]);
    await expect(readDevice(t)).rejects.toThrow(/bytes/);
  });
});

it('distinguishes the V20 descriptor from all supported single-block sizes', () => {
  expect(descriptorSize('xt2.0')).toBe(BLOCK_SIZE);
  expect(descriptorSize('xt')).toBe(XT_SIZE);
  expect(descriptorSize(' XT2 Test ')).toBe(BLOCK_SIZE);
  expect(descriptorSize('XT-Original')).toBe(XT_SIZE);
  for (const name of ['XT3', 'XT20', 'XTended', 'Classic II']) expect(descriptorSize(name)).toBeUndefined();
  expect(descriptorSize('')).toBeUndefined();
  expect(() => new Stick(new MockStick(), descriptorSize('V20'))).toThrow(/size/);
  for (const n of [0, 1023, 2000, 3072, 4097, 6144]) expect(() => loadBlockFile(new Uint8Array(n))).toThrow(/bytes/);
});

it('retains a Classic header, rejects device-owned changes and tolerates out-of-range sensor references', () => {
  const b = short(CLASSIC_SIZE);
  const edit = b.slice(); edit[0] ^= 1;
  expect(writeRefusal(b, edit)).toMatch(/header/);
  edit.set([0, 0, 0]);
  expect(() => cfgEncrypt(edit)).toThrow(/parameter block/);
  b[0x3c] |= 15;
  expect(deviceReport('Test', b, b, new Map()).axes[0].sensor).toBe('Unavailable');
});

it.each([
  ['Gunfighter MCG Ultimate', 0x9d, 0xa0, 0x0c, 0x2118],
  ['Gladiator EVO OT left', 0x2f, 0x2f, 0x11, 0x2122],
  ['Gladiator NXT right', 0xbe, 0xb3, 0x11, 0x2122],
] as const)('round-trips the early XT2 %s header and protects all four bytes on transfer', async (_, first, second, type, version) => {
  const b = demoBlock();
  b.set([first, second, type, 0xff]);
  b.set([version & 0xff, version >>> 8], 8);
  const original = withFixedCrc(b);
  const saved = cfgEncrypt(original);
  expect(loadBlockFile(saved)).toEqual(original);
  expect(loadBlockFile(original)).toEqual(original);
  const { unit, block } = await readDevice(new MockStick({ block: original }));
  expect(unit).toBeTruthy();
  expect(block).toEqual(original);
  for (const i of [0, 1, 2, 3]) {
    const other = original.slice();
    other[i] ^= 1;
    expect(writeRefusal(original, other)).toBeTruthy();
  }
  for (const [at, value] of [[2, 0x13], [2, 0xff], [3, 0x7f], [9, 0], [9, 0x31]]) {
    const other = original.slice();
    other[at] = value;
    expect(looksLikeBlock(other)).toBe(false);
  }
  saved[83] ^= 1;
  expect(() => loadBlockFile(saved)).toThrow(/checksum/);
});

it('strips only profile extensions and avoids duplicate V20 or backup suffixes', () => {
  expect(profileBaseName('Flight.v1.BAK')).toBe('Flight.v1');
  expect(profileBaseName('Flight.CFG.bak')).toBe('Flight');
  expect(profileBaseName('Flight.bin')).toBe('Flight');
  expect(profileBaseName('Flight-v20.cfg.BAK', true)).toBe('Flight');
  expect(profileBaseName('Flight-v20', true)).toBe('Flight-v20');
  expect(profileBaseName('Test.cfg.notes')).toBe('Test.cfg.notes');
});

// Optional external fixtures. They include calibration and must stay outside the repository.
const directory = process.env.VKB_PROFILE_DIR;
it.skipIf(!directory)('round-trips external profiles and checks published Gladiator layouts', async () => {
  const names = readdirSync(directory!).filter(p => /\.(cfg|bak)$/i.test(p));
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) {
    const file = new Uint8Array(readFileSync(join(directory!, name)));
    const b = loadBlockFile(file);
    expect(Buffer.from(cfgEncrypt(b)).equals(file), name).toBe(true);
    const self = b.slice();
    owners(b).forEach((owner, i) => {
      if (owner === i && physicalOf(b, i) === 'button')
        for (const f of physicalSettings(b, i)) f.write(self, f.read(b));
    });
    expect(self, 'Reapply both Shift values in ' + name).toEqual(b);
    const report = deviceReport(name, b, b, wiring(b));
    expect(reviewIssues(b, b)).toEqual([]);
    expect(composeSections(b, b, 255)).toEqual(b);
    const standard = demoBlock().slice(0, b.length);
    expect(profileDifferences(b, b)).toEqual([]);
    for (const row of [...profileDifferences(b, standard), ...changedAssignments(b, standard)]) {
      expect(typeof row.from).toBe('string');
      expect(typeof row.to).toBe('string');
    }
    const nxt = name.match(/^NXT_(Left|Right)\.(cfg|bak)$/);
    if (nxt) expect(stickModel(b).hand, name).toBe(nxt[1].toLowerCase());
    if (nxt || name.includes('Gladiator NXT')) expect(twoEncoders(b), name).toBe(true);
    if (/Gladiator[ _-]EVO/.test(name)) expect(twoEncoders(b), name).toBe(false);
    if (name === 'VKBsim_Gladiator_EVO_R_X4_Foundations.cfg') {
      const plan = planRebuild(standard, b);
      const rebuilt = plan.apply(new Set(plan.changes.keys()));
      expect(writeRefusal(standard, rebuilt)).toBeNull();
      expect(blockCrcOk(rebuilt)).toBe(true);
      expect(plan.changes.length).toBeGreaterThan(0);
    } else if (name === 'VKBsim_Gladiator_EVO_OT_L_X4_Foundations.cfg') {
      expect(rebuildRefusal(standard, b)).toMatch(/SCG-L/);
    }
    if (name === 'VKB NJoy32 XT PRO profile 1.cfg' || name === 'VKBsim Gladiator EVO R SEM  profile 1.cfg') {
      expect(report.axes.filter(a => a.active)).toHaveLength(6);
      expect(wiring(b).size).toBe(59);
      const points = [35, 46, 56, 66, 76, 87, 97, 107, 117, 128];
      for (const sensor of [4, 5]) expect(curveState(b, sensor)).toMatchObject({ on: true, index: sensor, points });
      const edited = b.slice(), expected = b.slice();
      setGain(edited, 4, 4, 86);
      expected[0xe8] = 86;
      expect(edited).toEqual(expected);
      const s = await connectDemo(false, b);
      const saved = await applyToStick(s, edited, noop);
      expect(saved).toEqual(withFixedCrc(expected));
      expect((await checkStick(s)).stored).toEqual(saved);
    }
    const published = name.match(/^GL(?:Pro_W)?_A(\d+)_B(\d+)_HAT(\d+)/);
    if (published) {
      expect(report.axes.filter(a => a.active).length, name).toBe(+published[1]);
      expect(b[0x1d], name).toBe(+published[2]);
      expect(b[0x1e] & 7, name).toBe(+published[3]);
    }
  }
});
