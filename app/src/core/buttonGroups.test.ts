import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { demoBlock } from './mock';
import { chooseRadioMaster, radioWarnings } from './buttonGroups';
import { reviewIssues } from './review';
import { ngReviewIssues } from './v20Review';
import { ngRadios } from './v20Buttons';
import { physicalRadios, physicalOf, physicalSettings } from './physical';
import { physicalEntry, physicalFunction } from './schema';
import { ngContact, ngLayer } from './v20';
import { ngButtonFields, ngFunction, ngOptions, setNgFunction } from './v20Buttons';
import { ngDeviceReport } from './v20Report';

for (const ng of [true, false]) describe((ng ? 'V20' : 'XT2') + ' radio groups and latches', () => {
  const i = 8, at = ng ? ngContact(i) : physicalEntry(i);
  const profile = (value: number) => {
    const b = ng ? ngExample() : demoBlock();
    b.set([0x5c, value, 0xa5], at);
    return b;
  };
  const field = (b: Uint8Array, label: string) =>
    (ng ? ngButtonFields(b, 'contact', i) : physicalSettings(b, i)).find(f => f.label === label)!;
  const kind = (b: Uint8Array) => ng ? ngFunction(b, 'contact', i) : physicalOf(b, i);

  it('reads all 224 radio bytes and writes only the requested bits', () => {
    for (let value = 0; value < 224; value++) {
      const b = profile(value);
      const group = field(b, 'Radio group');
      expect(kind(b)).toBe('radio');
      expect(group.read(b)).toBe((value >> 5) + 1);
      expect(field(b, 'Master at startup').read(b)).toBe(value & 1);
      expect(field(b, 'Alternate action').read(b)).toBe(value >> 1 & 1);
      for (let n = 1; n <= 7; n++) {
        group.write(b, n);
        expect(b[at + 1]).toBe((n - 1) * 32 + (value & 31));
        expect(kind(b)).toBe('radio');
      }
      expect(() => group.write(b, 8)).toThrow();
      expect(() => group.write(b, 0)).toThrow();
      field(b, 'Master at startup').write(b, 1);
      field(b, 'Alternate action').write(b, 1);
      expect([...b.slice(at, at + 3)]).toEqual([0x5c, 0xc3 | (value & 28), 0xa5]);
    }
  });

  it('distinguishes pulse and default state on every latch and confines reset sets to 0–3', () => {
    for (let value = 224; value < 256; value++) {
      const b = profile(value);
      expect(kind(b)).toBe('alt');
      const pulse = field(b, 'Pulse'), start = field(b, 'Start on'), set = field(b, 'Reset set');
      expect(start.read(b)).toBe(value & 1);
      expect(pulse.read(b)).toBe(1 - (value >> 1 & 1));
      expect(set.read(b)).toBe((value >> 2 & 3) ^ 3);
      set.write(b, set.read(b));
      expect(b[at + 1]).toBe(value);
      start.write(b, 0);
      pulse.write(b, 1);
      expect(b[at + 1]).toBe(value & 0xfc);
      const next = (set.read(b) + 1) % 4;
      set.write(b, next);
      expect([...b.slice(at, at + 3)]).toEqual([0x5c, 0xe0 | (next ^ 3) << 2, 0xa5]);
      expect(() => set.write(b, 4)).toThrow();
      expect(kind(b)).toBe('alt');
    }
  });

  it('moves startup flags in one group without changing paired storage, latches or other groups', () => {
    const table = ng ? ngRadios : physicalRadios;
    const review = ng ? ngReviewIssues : reviewIssues;
    const pos = ng ? ngContact : physicalEntry;
    const b = profile(0x42);
    for (const [line, data] of [[0, 0x43], [1, 0x40], [2, 0x41], [3, 0x21], [4, 0xe1], [7, 0x41]]) {
      b.set([0x5c, data], pos(line));
    }
    b.set([0x60, 0x10], pos(6)); // Encoder continuation on line 8 looks like a startup contact.
    const snapshot = b.slice();
    const members = table(b).filter(c => c.group === 3);
    expect(members.map(c => c.index)).toEqual([0, 1, 2, 8]);
    expect(radioWarnings(members)).toEqual(['Radio group 3 has multiple startup selections on lines 1, 3.']);
    expect(() => chooseRadioMaster(b, table, 7, 3)).toThrow(/no longer/);
    expect(() => chooseRadioMaster(b, table, 8, 4)).toThrow(/no longer/);
    expect(b).toEqual(snapshot);
    chooseRadioMaster(b, table, 8, 3);
    const expected = snapshot.slice();
    expected[pos(0) + 1] = 0x42;
    expected[pos(2) + 1] = 0x40;
    expected[pos(8) + 1] = 0x43;
    expect(b).toEqual(expected);
    expect(review(b, snapshot)).toContain('Radio group 3 has multiple startup selections on lines 1, 3.');
    expect(review(snapshot, snapshot)).toEqual([]);
    expect(review(snapshot, b)).toEqual([]);
  });

  it('reports the stored radio group and both flags', () => {
    const b = profile(0x43);
    const label = ng ? ngDeviceReport('Radio', b, b).buttons[i].physical : physicalFunction(b, i).detail;
    expect(label).toContain('group 3, master, alternate');
  });
});

it('preserves a virtual alternate record without offering new ones', () => {
  const b = ngExample();
  b.set([0x5c, 0xff, 0xa5], ngLayer(2));
  const before = b.slice();
  expect(ngFunction(b, 'layer', 2)).toBe('alt');
  expect(ngOptions('layer')).not.toContain('alt');
  expect(ngButtonFields(b, 'layer', 2)).toEqual([]);
  expect(() => setNgFunction(b, 'layer', 2, 'alt')).toThrow();
  expect(b).toEqual(before);
});
