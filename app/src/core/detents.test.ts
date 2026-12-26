import { detentWriteRefusal } from './detentGuard';
import { describe, expect, it } from 'vitest';
import {
  activeSet, clearDetent, copySet, detentAddresses, detentControls, detentLayout, detentPool, detentWarnings, ENABLED,
  eventLines, makeActive, measureDetent, NEW_DETENTS, readDetent, resizeSet, setType, tecsControls, throttleFamily, throttleTenths,
} from './detents';
import { readTecsSet, renameTecs, tecsName } from './detentBank';
import { profileDifferences } from './profileDifferences';
import { demoBlock } from './mock';
import { reviewIssues } from './review';
import { checkValues } from './testFields';

const variable = () => {
  const b = demoBlock(); NEW_DETENTS.write(b, 1);
  return b;
};

describe('STECS and TECS detents', () => {
  it('protects both TECS layouts including names while allowing adjacent changes', () => {
    const original = demoBlock();
    for (const pid of [0x13d, 0x13e, 0x13f]) {
      expect(detentLayout(pid, 'STECS')).toBe('unconfirmed');
      for (const at of [0x740, 0x78f, 0xb00, 0xb0b, 0xb10, 0xbd7, 0xc00, 0xd80, 0xdb1]) {
        const next = original.slice(); next[at] ^= 1;
        expect(detentWriteRefusal(pid, original, next)).toMatch(/detent format/);
        expect(detentWriteRefusal(0x13c, original, next)).toBeNull();
      }
      const next = original.slice();
      for (const at of [0x73f, 0x790, 0xaff, 0xdb2]) next[at] ^= 1;
      expect(detentWriteRefusal(pid, original, next)).toBeNull();
    }
  });
  it('resolves hardware variants and all ten fixed-stride sets without touching adjacent records', () => {
    expect(throttleFamily(0x12b)).toBe('stecs');
    expect(throttleFamily(0x13e)).toBe('tecs');
    expect(throttleFamily(0x200)).toBeUndefined();
    const b = demoBlock();
    const at = detentAddresses(b, 9, 'stecs')[3];
    expect(at).toBe(0xbfa);
    b[at + 3] = 1; b[at + 5] = 0xaa;
    setType(b, at, 'stecs', 3, 4);
    const fields = detentControls(b, at, 'stecs');
    fields.position.write(b, 83.7); fields.width.write(b, 12.6); fields.correction.write(b, 90);
    fields.event.write(b, 7); fields.button.write(b, 125); fields.pulse.write(b, 1);
    expect([...b.slice(at, at + 6)]).toEqual([0x2c, 0xda, 0xef, 183, 253, 170]);
    expect(readDetent(b, at)).toEqual({ type: 4, position: 83.7, width: 12.6, correction: 90,
      event: 7, button: 125, soft: false, pulse: true });
    expect(eventLines(readDetent(b, at))).toEqual([125, 126, 127, 128]);
    expect(b[0xc00]).toBe(0);
    expect(() => detentAddresses(b, 10, 'stecs')).toThrow();
    expect(() => clearDetent(b, 0xb0f)).toThrow();
    expect(() => readDetent(b, 0xd80)).toThrow();
    clearDetent(b, at);
    expect(b.slice(0xb00, 0xc00).some(Boolean)).toBe(false);
  });

  it('treats 0.94.52 profiles as five named sets of five rows independently of the legacy flag', () => {
    const b = demoBlock();
    b[0xb0b] = 0xf0;
    expect(detentAddresses(b, 4, 'tecsXT')).toEqual([0xbb0, 0xbb8, 0xbc0, 0xbc8, 0xbd0]);
    expect(() => detentAddresses(b, 5, 'tecsXT')).toThrow();
    expect(() => readDetent(b, 0xb16, 'tecsXT')).toThrow();
    expect(() => readDetent(b, 0xbd8, 'tecsXT')).toThrow();
    expect(() => makeActive(b, 5, 'tecsXT')).toThrow();
    makeActive(b, 4, 'tecsXT');
    expect(b[0xb0b]).toBe(0xf4);
    const at = 0xbd0;
    b.set([0x49, 0, 0, 0, 1, 0, 0xdc, 0xa5, 0xa6, 0x63], at - 1);
    const original = b.slice();
    renameTecs(b, 4, 'Afterburner');
    expect(profileDifferences(original, b, 'tecsXT')).toEqual([
      { area: 'Set 5', label: 'Set name', from: '', to: 'Afterburner' },
    ]);
    setType(b, at, 'tecsXT', 4, 3);
    const fields = detentControls(b, at, 'tecsXT');
    fields.position.write(b, 83.7); fields.width.write(b, 12.6); fields.correction.write(b, 90);
    fields.event.write(b, 7); fields.button.write(b, 125); fields.pulse.write(b, 1); fields.soft.write(b, 1);
    expect([...b.slice(at - 1, at + 9)]).toEqual([0x49, 0x2b, 0xda, 0xef, 183, 253, 0xdd, 0xa5, 0xa6, 0x63]);
    expect(readTecsSet(b, 4).records).toEqual(b.slice(at, at + 8));
    expect(profileDifferences(original, b, 'tecsXT')).toContainEqual(
      { area: 'Set 5 · Detent 5', label: 'Detent type', from: 'Off', to: 'V' });
    expect(profileDifferences(original, b, 'unconfirmed')).toEqual([]);
    copySet(b, 4, 1, 'tecsXT');
    expect(tecsName(b, 1)).toBe('Afterburner');
    expect(b.slice(0xb38, 0xb60)).toEqual(b.slice(0xbb0, 0xbd8));
    clearDetent(b, at, 'tecsXT');
    expect(b.slice(at - 1, at + 9)).toEqual(original.slice(at - 1, at + 9));
  });

  it('round-trips packed controls and preserves mixed header bits', () => {
    const b = demoBlock(); b[0xb0b] = 0x50;
    checkValues(b, [...tecsControls, ENABLED, NEW_DETENTS]);
    checkValues(b, Object.values(detentControls(b, 0xb10, 'stecs')));
    checkValues(b, Object.values(detentControls(b, 0xc00, 'tecs')));
    makeActive(b, 9, 'stecs'); expect(b[0xb0b]).toBe(0x59);
    NEW_DETENTS.write(b, 1); makeActive(b, 15, 'tecs'); expect(b[0xb0b]).toBe(0xdf);
    expect(activeSet(b)).toBe(15);
    expect(() => makeActive(b, 16, 'tecs')).toThrow();
  });

  it('captures raw edges in either direction and rejects spans too large for the record', () => {
    expect(throttleTenths(-10000)).toBe(0);
    expect(throttleTenths(8191)).toBe(999);
    expect(measureDetent(-512, 512, 'stecs')).toEqual({ position: 49.9, measured: 6.5, width: 6.5 });
    expect(measureDetent(512, -512, 'stecs')).toEqual(measureDetent(-512, 512, 'stecs'));
    expect(measureDetent(0, 0, 'tecs').width).toBe(5);
    expect(() => measureDetent(5500, -5300, 'stecs')).toThrow();
    expect(() => throttleTenths(NaN)).toThrow();
  });

  it('inserts, copies and deletes variable-length sets while preserving following data', () => {
    const b = variable();
    const at = resizeSet(b, 5, { append: true });
    expect(at).toBe(0xc00);
    setType(b, at, 'tecs', 0, 6); b[at + 5] = 0xab;
    resizeSet(b, 1, { append: true }); resizeSet(b, 1, { append: true });
    expect([...b.slice(0xd80, 0xd88)]).toEqual([1, 1, 3, 3, 3, 3, 4, 0]);
    expect(detentAddresses(b, 5, 'tecs')).toEqual([0xc0c]);
    copySet(b, 5, 0, 'tecs');
    expect([...b.slice(0xc00, 0xc06)]).toEqual([...b.slice(0xc12, 0xc18)]);
    resizeSet(b, 1, { remove: 0 });
    expect(detentAddresses(b, 5, 'tecs')).toEqual([0xc0c]);
    expect(b[0xc11]).toBe(0xab);
    copySet(b, 2, 0, 'tecs');
    expect(detentPool(b).used).toBe(2);
    expect(detentAddresses(b, 5, 'tecs')).toEqual([0xc06]);
    expect(readDetent(b, 0xc06).type).toBe(6);
    expect(b[0xc0b]).toBe(0xab);
  });

  it('stops at capacity and rejects corrupt or occupied ranges without partial changes', () => {
    const b = variable();
    for (let n = 0; n < 64; n++) resizeSet(b, Math.floor(n / 5), { append: true });
    expect(detentPool(b).available).toBe(0);
    const full = b.slice();
    expect(() => resizeSet(b, 14, { append: true })).toThrow('full');
    expect(() => copySet(b, 1, 14, 'tecs')).toThrow('full');
    expect(b).toEqual(full);
    b[0xd82] = 2;
    expect(() => resizeSet(b, 0, { remove: 1 })).toThrow('Invalid');
    const c = variable(); c[0xc01] = 0x80;
    expect(() => resizeSet(c, 0, { append: true })).toThrow('unindexed');
    expect(c[0xc01]).toBe(128);
  });

  it('flags overlapping regions, duplicate event lines and unsupported pair ranges', () => {
    const b = demoBlock();
    for (const at of detentAddresses(b, 1, 'stecs').slice(0, 2)) {
      setType(b, at, 'stecs', 0, 3);
      const f = detentControls(b, at, 'stecs');
      f.button.write(b, 127); f.event.write(b, 7);
    }
    const issues = detentWarnings(b, 'stecs', 1).join(' ');
    expect(issues).toMatch(/overlaps/);
    expect(issues).toMatch(/shared/);
    expect(issues).toMatch(/past 128/);
    ENABLED.write(b, 1);
    expect(reviewIssues(demoBlock(), b, 'stecs').join(' ')).toMatch(/Set 2 .*past 128/);
    expect(reviewIssues(b, b)).toEqual([]);
    NEW_DETENTS.write(b, 1);
    b[0xd80] = 255;
    expect(reviewIssues(demoBlock(), b, 'tecs').join(' ')).toMatch(/invalid offsets/);
  });
});
