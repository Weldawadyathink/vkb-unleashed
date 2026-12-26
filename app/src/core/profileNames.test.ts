import { describe, expect, it } from 'vitest';
import { capabilities } from './metadata';
import { checkedName, decodeProfileNames, mergeProfileNames, parseProfileNames, profileNameFile, slotLabel } from './profileNames';

describe('profile ID labels', () => {
  it('accepts the three documented Windows sections and ignores unrelated settings', () => {
    for (const section of ['ProfileNames', 'Profiles', 'User']) {
      const input = '[Other]\nProfile 6=no\n[' + section + ']\n Profile 2 = "My plane"\r\nprofile 19=Trim=1; gear\nProfile 50=\n[Target]\nProfile 1=Ignored';
      expect([...parseProfileNames(input)]).toEqual([[2, 'My plane'], [19, 'Trim=1; gear']]);
    }
  });

  it('exports all 256 values and Unicode in a sorted Windows file with no other settings', () => {
    const names = new Map(Array.from({ length: 256 }, (_, n) => [255 - n, 'Летать · 航空 · 🛩 ' + n] as const));
    const bytes = profileNameFile(names);
    expect([...bytes.subarray(0, 2)]).toEqual([255, 254]);
    expect(new TextDecoder('utf-16le').decode(bytes)).toMatch(/^\[ProfileNames\]\r\nProfile 0=Летать/);
    expect(decodeProfileNames(bytes)).toEqual(names);
    expect(decodeProfileNames(Uint8Array.from(Buffer.from(bytes).swap16()))).toEqual(names);
  });

  it('lets users specify older Windows encodings instead of guessing a profile name', () => {
    const data = Uint8Array.of(...new TextEncoder().encode('[User]\r\nProfile 1='), 0xd0, 0xf3, 0xe4);
    expect(() => decodeProfileNames(data)).toThrow(/encoding/);
    expect(decodeProfileNames(data, 'windows-1251').get(1)).toBe('Руд');
    expect(decodeProfileNames(data, 'windows-1252').get(1)).toBe('Ðóä');
  });

  it('rejects duplicate, malformed and misleading labels', () => {
    for (const row of ['Profile 1=One\nProfile 01=Two', 'Profile 256=Too many', 'Profile 2=left\u202eright',
      'Profile 3=' + 'a'.repeat(121), 'Profile 3=\0', 'Profile 1=', 'Profile 1-', 'PID=17'])
      expect(() => parseProfileNames('[ProfileNames]\n' + row)).toThrow();
    expect(() => checkedName(0, 'A\nProfile 2=Other')).toThrow();
    expect(() => checkedName(17, '"Quoted"')).toThrow();
    expect(() => decodeProfileNames(new Uint8Array(262145))).toThrow();
  });

  it('requires opt-in for conflicts and keeps unrelated entries', () => {
    const names = new Map([[5, 'A'], [10, 'B'], [12, 'C']]);
    const incoming = new Map([[5, 'D'], [10, 'B'], [7, 'E']]);
    const keep = mergeProfileNames(names, incoming, false);
    expect(keep).toMatchObject({ added: 1, changes: 1, conflicts: [5] });
    expect(keep.next.get(5)).toBe('A');
    const replace = mergeProfileNames(names, incoming, true);
    expect(replace.changes).toBe(2);
    expect(replace.next.get(5)).toBe('D');
    expect(replace.next.get(12)).toBe('C');
    expect(names.get(5)).toBe('A');
  });

  it('uses only the high byte of a complete hex attribute and keeps the USB description visible', () => {
    const info = capabilities({ version: 0x220c, values: {
      20: '000001FFPrimary', 21: 'FF000203Actual', 22: '07112233', 23: 'FF-not-hex', 24: '07000000Blue',
    } });
    const names = new Map([[0, 'No override'], [255, 'Saved'], [7, 'Blue']]);
    expect(slotLabel(info, 0, names)).toBe('Primary');
    expect(slotLabel(info, 1, names)).toBe('ID 255 · Saved · Actual');
    expect(slotLabel(info, 2, names)).toBe('ID 7 · Blue');
    expect(slotLabel(info, 3, names)).toBe('FF-not-hex');
    expect(slotLabel(info, 4, names)).toBe('ID 7 · Blue');
    expect(info.profiles[1]).toBe('Actual');
  });
});
