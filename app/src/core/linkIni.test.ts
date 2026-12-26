import { describe, expect, it } from 'vitest';
import { openLinkBindings, openLinkPair, pairMismatch, readLinkBindings, readLinkPair, unavailableBindings, writeLinkBindings, writeLinkPair } from './linkIni';
import { hostKeys, modifiers, type KeyBinding } from './modifiers';

const example: KeyBinding[] = [{ key: 'Control', index: 0 }, { key: 'Tab', index: 8 }];

describe('VKB-Link 0.8.2 keyboard settings', () => {
  it('round trips every pair of key and destination selectors', () => {
    const options = hostKeys.flatMap(key => modifiers.map((_, index) => ({ key, index })));
    for (const a of options) for (const b of options) {
      const ini = writeLinkBindings([a, b]);
      expect(readLinkBindings(ini)).toEqual([a, b]);
    }
    expect(writeLinkBindings(example)).toBe('[Common]\r\nKbd1F=1\r\nKbd1_Bind=0\r\nKbd2F=4\r\nKbd2_Bind=8\r\n');
  });

  it('only reads recognized Common keys, regardless of case or UTF-16 Windows encoding', async () => {
    const text = '; Settings\r\n[COMMON]\r\nAutoStart=1\r\n KBD1f = 01\r\nLink=1\r\nKbd2F=4\r\nKbd2_Bind=8\r\n[Target]\r\nKbd1F=2\r\nName=Игрок';
    const encoded = Buffer.from('\ufeff' + text, 'utf16le');
    for (const bytes of [new Blob([text]), new Blob([encoded]), new Blob([Buffer.from(encoded).swap16()])])
      expect(await openLinkBindings(bytes)).toEqual(example);
    expect(readLinkBindings('[Common]\nKbd1F=2')).toEqual([{ key: 'Alt', index: 0 }, { key: 'Off', index: 0 }]);
    expect(unavailableBindings(example, 3)).toEqual(['Tab → Sub 7']);
    expect(unavailableBindings(example, 0x7f00)).toEqual(['Control → Shift 1']);
    expect(unavailableBindings(example, 0x7f03)).toEqual([]);
    expect(unavailableBindings([{ key: 'Off', index: 1 }], 0)).toEqual([]);
  });

  it('refuses duplicates, oversized files, invalid indices, binary data and unrelated INI files', async () => {
    const ini = writeLinkBindings(example);
    for (const text of ['', '[Common]\nAutoStart=1', '[Target]\nKbd1F=2', 'Kbd1F=3', ini + '\0', ini + '[Common]',
      ini + 'KBD2_Bind=4', '[Common]\nKbd1F=2\nKbd1_Bind', '[Common]\nKbd2F=4\nKbd1_Bind=9',
      ...['5', '-1', '255', '1.0', '1; hi', '0x1', ''].map(v => '[Common]\nKbd1F=' + v)]) {
      expect(() => readLinkBindings(text)).toThrow();
    }
    await expect(openLinkBindings(new Blob([ini, ' '.repeat(65536)]))).rejects.toThrow(/64 KiB/);
    expect(() => writeLinkBindings([])).toThrow();
    expect(() => writeLinkBindings([{ ...example[0], index: 9 }, example[1]])).toThrow();
  });
});

describe('VKB-Link and zLink2 controller pairs', () => {
  const pair = { source: 0x2234, target: 0x125 };
  const ini = '[Common]\r\nSource VID=231D\r\nSource PID=2234\r\nTarget VID=231D\r\nTarget PID=0125\r\n';
  it('retains leading zeros, ignores all optional data and checks either end independently', async () => {
    expect(writeLinkPair(pair)).toBe(ini);
    const both = ini.toLowerCase() + 'Target ID=private\nAutoStart=1\nKbd1F=2\n[Target]\nSource PID=0000';
    expect(readLinkBindings(both)[0].key).toBe('Alt');
    expect(readLinkPair(both)).toEqual(pair);
    expect(readLinkPair(ini + 'Kbd1F=999')).toEqual(pair);
    const raw = Buffer.from('\ufeff' + both, 'utf16le');
    for (const file of [new Blob([raw]), new Blob([Buffer.from(raw).swap16()])]) expect(await openLinkPair(file)).toEqual(pair);
    expect(pairMismatch(pair, 0x2234, 0x125)).toBe('');
    expect(pairMismatch(pair, undefined, 0x204)).toContain('expects target 0125');
    expect(pairMismatch(pair, 0x131)).toContain('expects source 2234');
    expect(pairMismatch(undefined, 0x131, 0x204)).toBe('');
    expect(readLinkPair(writeLinkPair({ source: 0x125, target: 0x125 }))).toEqual({ source: 0x125, target: 0x125 });
  });
  it('rejects wrong vendors, loaders, repeated keys, missing fields and broken numbers', async () => {
    for (const text of [ini + 'SOURCE PID=2234', ini + '[common]', ini + '\0', ini.replace('[Common]', '[Target]'),
      ini.replace('231D', '231F'), ini.replace('Target VID=231D', 'Target VID=231E'),
      ini.replace('Source PID=2234', ''), ...['0x12', '123', '12345', '0911', '0912', '0913', '0915', '0916', '0000', 'x125', '12\n34']
        .map(v => ini.replace('0125', v))]) expect(() => readLinkPair(text)).toThrow();
    for (const source of [0, -1, 0x0915, 0x10000, NaN, 0.5]) expect(() => writeLinkPair({ ...pair, source })).toThrow();
    await expect(openLinkPair(new Blob([ini, ' '.repeat(65536)]))).rejects.toThrow(/64 KiB/);
  });
});
