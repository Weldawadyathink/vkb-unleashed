import { describe, expect, it } from 'vitest';
import { ngExample, V20Peer } from '../../tests/v20Peer';
import { capabilities } from './metadata';
import { checkPair, ngAdvanced, ngAxis, ngAxisFields, ngContact, ngCurve, ngDifferences, ngLayer, ngLine,
  ngOutput, ngVirtual, ngVirtualFields, openPair } from './v20';
import { ngSlots, readPair } from './v20Usb';
import { setOutputAt } from './outputs';
import { loadBlockFile } from './block';

const info = capabilities({ values: { 12: 'V20', 19: '#0185' }, version: 0 });
const acquire = (t: V20Peer, slot: number) => readPair(t, info, slot, () => {});

describe('two-record V20 profiles', () => {
  it.each([0, 2, 7])('requests both records and restores the selector for slot %i', async slot => {
    const t = new V20Peer();
    const pair = await acquire(t, slot);
    expect(pair).toHaveLength(6144);
    expect(t.selected).toEqual(slot ? [slot, 0] : [0]);
    expect(t.reads).toEqual([0, 3072 * (slot + 1)]);
    expect(pair[3072 + 11]).toBe(slot);
    expect(() => loadBlockFile(pair)).toThrow();
  });
  it('requires the V20 descriptor and a listed profile before sending anything', async () => {
    const t = new V20Peer();
    for (const generation of ['', 'XT2', 'Classic', 'V19']) {
      await expect(readPair(t, { ...info, generation }, 0, () => {})).rejects.toThrow(/V20 device/);
    }
    expect(ngSlots({ ...info, slots: undefined })).toEqual([0]);
    for (const slot of [-1, 1, 3.5, 8]) await expect(acquire(t, slot)).rejects.toThrow(/occupied/);
    expect(t.selected).toEqual([]);
    expect(t.reads).toEqual([]);
  });
  it('restores the selector after transfer or format errors and detects interrupted cleanup', async () => {
    const t = new V20Peer();
    t.corrupt = true;
    await expect(acquire(t, 2)).rejects.toThrow(/CRC-16/);
    expect(t.slot).toBe(0);
    t.corrupt = false; t.duplicate = true;
    await expect(acquire(t, 7)).rejects.toThrow(/identical/);
    expect(t.slot).toBe(0);
    t.duplicate = false; t.refuseRestore = true;
    await expect(acquire(t, 2)).rejects.toThrow(/Restart/);
  });
  it('rejects blank or incomplete records, oversized files and incompatible containers', async () => {
    expect(() => checkPair(new Uint8Array(3072))).toThrow(/records/);
    expect(() => checkPair(new Uint8Array(6144))).toThrow(/empty/);
    await expect(openPair(new File([ngExample()], 'test.cfg'))).rejects.toThrow(/raw/);
    await expect(openPair(new File([new Uint8Array(6145)], 'test.bin'))).rejects.toThrow(/raw/);
    const data = ngExample();
    expect((await openPair(new File([data], 'test.BIN'))).data).toEqual(data);
  });
  it('bounds each record table and keeps separate input and logical settings', () => {
    expect(ngVirtual(31) + 12).toBe(ngAxis(0));
    expect(ngAxis(31) + 4).toBe(ngCurve(0));
    expect(ngCurve(7) + 10).toBe(0xc00 + 0x270);
    for (const [table, count] of [[ngAxis, 32], [ngVirtual, 32], [ngCurve, 8], [ngContact, 128],
      [ngOutput, 128], [ngLayer, 160]] as const) {
      expect(() => table(-1)).toThrow();
      expect(() => table(count)).toThrow();
      expect(table(count - 1)).toBeLessThan(6144);
    }
    const before = ngExample(), data = before.slice();
    const axis = ngAxisFields(31), input = ngVirtualFields(data, 31);
    axis.find(d => d.label === 'Anti-deadzone (%)')!.write(data, 12.5);
    axis.find(d => d.label === 'Invert output')!.write(data, 1);
    input.find(d => d.label === 'Response curve')!.write(data, 1);
    input.find(d => d.label === 'Curve number')!.write(data, 3);
    expect(data[ngAxis(31) + 3]).toBe(125);
    expect(data[ngAxis(31)]).toBe(191);
    expect(data[ngAxis(31) + 1]).toBe(1);
    axis.find(d => d.label === 'Reverse source data')!.write(data, 1);
    expect(data[ngAxis(31) + 1]).toBe(129);
    expect(data[ngVirtual(31) + 1]).toBe(10);
    expect(ngDifferences(data, before)).toEqual([ngVirtual(31) + 1, ngAxis(31), ngAxis(31) + 1, ngAxis(31) + 3]);
    expect(data.subarray(0, 3072)).toEqual(before.subarray(0, 3072));
  });
  it('never interprets a large low deadzone as an invalid or self-referential axis', () => {
    const data = ngExample();
    const field = (name: string) => ngVirtualFields(data, 30).find(d => d.label === name)!;
    field('Low deadzone (%)').write(data, 22);
    field('Circular deadzone').write(data, 1);
    expect(field('Paired axis').read(data)).toBe(32);
    expect(() => field('Paired axis').write(data, 31)).toThrow(/different axis/);
    field('Circular deadzone').write(data, 0);
    expect(field('Low deadzone (%)').read(data)).toBe(0);
  });

  it('changes only the requested logical line and the advanced mapping bit', () => {
    const before = ngExample();
    before[0xc0c] = 0xe0;
    const data = before.slice();
    ngAdvanced.write(data, 1);
    setOutputAt(data, ngOutput(127), 'button');
    expect(ngLine(data, 127).name).toBe('Button 1');
    expect(data[0xc0c]).toBe(0xe1);
    expect(ngDifferences(data, before)).toEqual([0xc0c, 0xc00 + 0x6c0 + 254]);
  });
});
