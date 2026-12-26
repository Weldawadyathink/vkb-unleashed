import { describe, expect, it } from 'vitest';
import { buttonNames, capabilities, infoIndices, utf16String } from './metadata';
import { demoBlock, type MockStick } from './mock';
import { wiring } from './wiring';
import { connectDemo, sameConfig } from '../session';
import { canReadStrings, descriptorStrings, readMetadata, usbFirmware } from '../usbMetadata';
import { readSlot } from '../maintenance';

it('reads the USB firmware byte and low nibbles without decimal conversion', () => {
  const v = (a: number, b: number, c: number) => usbFirmware({ deviceVersionMajor: a, deviceVersionMinor: b, deviceVersionSubminor: c });
  expect(v(34, 0, 12)).toBe(0x220c);
  expect(v(33, 9, 14)).toBe(0x219e);
  expect(v(0x18, 0, 8)).toBe(0x1808);
  expect(usbFirmware({})).toBe(0);
  for (const bad of [-1, NaN, 4.2, 256]) expect(v(bad, 0, 1)).toBe(0);
  expect(v(1, 16, 0)).toBe(0);
  expect(v(1, 0, 16)).toBe(0);
});

function stringData(s: string) {
  const bytes = new Uint8Array(8 + s.length * 2).fill(255);
  const view = new DataView(bytes.buffer, 3, s.length * 2 + 2);
  view.setUint8(0, view.byteLength);
  view.setUint8(1, 3);
  for (let i = 0; i < s.length; i++) view.setUint16(2 + 2 * i, s.charCodeAt(i), true);
  return view;
}

describe('optional controller strings', () => {
  it('displays unambiguous revision markers without inferring a platform or generation', () => {
    const info = (value: string) => capabilities({ version: 0, values: { 14: value } });
    expect(info('BlackBox_Mk2')).toMatchObject({ revision: 'Mk2', platform: '', generation: '' });
    expect(info(' Mk3 (B) ').revision).toBe('Mk3');
    for (const value of ['', 'Mk20', 'Mk3a', 'Mk4', 'Mk2/Mk3', 'OtherMk2'])
      expect(info(value).revision).toBeUndefined();
  });

  it('uses the occupied mask separately from the upper byte and honors blank names', () => {
    const info = capabilities({ version: 0x220c, values: {
      8: 'Black Box', 10: '*0', 12: 'XT2', 19: '#03A1', 20: '00000080Main ', 25: 'B278FE04Ось', 27: 'Spare',
    } });
    expect(info).toMatchObject({ version: 0x220c, platform: 'Black Box', generation: 'XT2', status: 'Default',
      slots: 161, available: 3, profiles: ['Main', '', '', '', '', 'Ось', '', 'Spare'] });
    expect(info.profileIds).toEqual([0, 0, 0, 0, 0, 178, 0, 0]);
    for (const bad of ['0302', '#000', '#010101', '#x001', '#FF 2'])
      expect(capabilities({ version: 0, values: { 19: bad } }).slots).toBeUndefined();
  });

  it('ignores unrelated descriptors and keeps physical diagram keys with numbered labels', () => {
    const labels = buttonNames({ version: 0, values: {
      99: 'B#40 Not a label', 100: 'B#010   Fire', 101: 'B#00 Zero', 102: 'B#129 Beyond',
      110: 'B#128 Aux\u0000\u202e', 120: 'B#1', 130: '10 Wrong', 199: 'B#03 Flaps', 200: 'B#41 Nope',
    } });
    expect([...labels]).toEqual([[10, 'Fire'], [128, 'Aux'], [3, 'Flaps']]);
    const controls = wiring(demoBlock(), 0x200, labels);
    expect(controls.get(10)).toEqual({ ...wiring(demoBlock(), 0x200).get(10), name: 'Fire' });
    expect(controls.get(128)).toMatchObject({ owner: 'USB label', name: 'Aux' });
  });

  it('respects view offsets, language, descriptor kind, encoding, and length', async () => {
    expect(utf16String(stringData(' Système\u0001 🎮 '))).toBe('Système 🎮');
    expect(utf16String(undefined)).toBe('');
    for (const data of [[0], [2,3], [4,1,20,1], [3,3,1], [6,3,0,3]])
      expect(utf16String(new DataView(Uint8Array.from(data).buffer))).toBe('');
    const indices: number[] = [];
    const device: Parameters<typeof descriptorStrings>[0] = {
      opened: true, productId: 512, vendorId: 0x231d, open: async () => {}, close: async () => {},
      async controlTransferIn(setup, length) {
        const i = setup.value - 0x300;
        indices.push(i);
        expect(length).toBe(255);
        expect(setup).toMatchObject({ recipient: 'device', requestType: 'standard', request: 6, index: i ? 0x407 : 0 });
        if (!i) return { status: 'ok', data: stringData('\u0407') };
        if (i === 12) return { status: 'ok', data: stringData('XT2') };
        return { status: 'stall' };
      },
    };
    expect(await descriptorStrings(device, 'info')).toEqual({ version: 0, values: { 12: 'XT2' } });
    expect(indices).toEqual([0, ...infoIndices]);
    indices.length = 0;
    await expect(descriptorStrings(device, 'labels')).rejects.toThrow(/did not return/);
    expect(indices).toEqual([0, ...Array.from({ length: 100 }, (_, n) => 100 + n)]);
  });

  it('loads synthetic inventory and names without issuing profile commands', async () => {
    const s = await connectDemo();
    expect(canReadStrings(s)).toBe(true);
    await readMetadata(s, 'info');
    await readMetadata(s, 'labels');
    expect(s.capability?.slots).toBe(5);
    expect(s.labels?.get(10)).toBe('Primary trigger');
    expect((s.transport as MockStick).commands).toEqual([]);
    const slot = await readSlot(s, 2);
    expect(sameConfig(slot, s.original)).toBe(false);
    expect((s.transport as MockStick).slot).toBe(0);
  });
});

it('distinguishes an unavailable capability string from an explicit T-Link declaration', () => {
  const testLink = (name: string) => capabilities({ version: 0x220c, values: { 7: name } }).tLink;
  expect(testLink('')).toBeUndefined();
  expect(testLink(' T-Link ')).toBe(true);
  expect(testLink('T-Link 2.20')).toBe(true);
  expect(testLink('Other')).toBe(false);
  expect(testLink('No T-Link')).toBe(false);
});
