import { describe, expect, it } from 'vitest';
import { hex } from './bytes';
import { openCapture, parseCapture, ReplayCursor, saveReplay } from './replay';
import { reportFormats, Tester } from './tester';

const collections = [{
  usagePage: 1, usage: 4, inputReports: [{ reportId: 1, items: [
    { reportSize: 8, reportCount: 1, usages: [0x10030], logicalMinimum: 0, logicalMaximum: 255, strings: ['private label'] },
    { reportSize: 1, reportCount: 8, isRange: true, usageMinimum: 0x90001, usageMaximum: 0x90008 },
  ] }], featureReports: [{ reportId: 89, items: [] }],
}];
const descriptor = JSON.stringify({ productName: 'Private', vendorId: 0x231d, productId: 0x200, collections });
const encoded = (t: Tester) => new TextDecoder().decode(saveReplay(t, t.source === 'USB' ? collections : undefined));
const usb = 'time_ms,report_id,hex_data\n';
const game = 'time_ms,source,axes,button_levels\n';

describe('offline input replay', () => {
  it('preserves short presses, repeated timestamps and exact sensor values on roundtrip and seek', () => {
    const t = new Tester('USB', reportFormats(collections));
    t.startCapture();
    t.usb(1, Uint8Array.of(13, 0), 50);
    t.usb(1, Uint8Array.of(243, 5), 51);
    t.usb(1, Uint8Array.of(243, 1), 51);
    t.usb(1, Uint8Array.of(91, 0), 53.25);
    expect(() => encoded(t)).toThrow('Stop');
    t.capturing = false;
    const file = encoded(t);
    expect(file).not.toContain('private');
    expect(file).not.toContain('featureReports');
    const player = new ReplayCursor(parseCapture(file));
    expect(player.duration).toBe(3.25);
    expect(player.index).toBe(0);
    expect(player.position(1)).toBe(2);
    expect(player.position(0.99)).toBe(0);
    expect(player.position(4000)).toBe(3);
    expect(player.advance(3, 1)).toBe(false);
    expect(player.reader.buttons[2].held).toBe(true);
    expect(player.reader.axes[0].value).toBe(243);
    expect(player.advance(3)).toBe(true);
    expect(player.reader.recent()).toEqual(t.recent());
    expect(player.reader.buttons[0].duration).toBe(2.25);
    expect(player.reader.timing.get(1)?.summary()).toEqual(t.timing.get(1)?.summary());
    player.advance(0);
    expect(player.reader.recent()).toHaveLength(0);
    expect(player.reader.axes[0].value).toBe(13);
    player.advance(2);
    expect(player.reader.buttons[2]).toMatchObject({ held: false, hits: 1, duration: 0 });
    expect(player.reader.buttons[0].held).toBe(true);
    expect(() => player.advance(4)).toThrow('position');
    expect(() => player.advance(-1)).toThrow('position');
    expect(() => player.advance(2, 0)).toThrow('position');
  });

  it('preserves gamepad presses independently of button level and marks inferred legacy data', () => {
    const pad = { axes: [0.125, -1.2e-7], buttons: [{ pressed: false, value: 0.9 }] };
    const t = new Tester('Gamepad', [], pad);
    t.startCapture(); t.gamepad(pad, 0);
    pad.buttons[0] = { pressed: true, value: 0.25 };
    t.gamepad(pad, 20);
    t.capturing = false;
    const cursor = new ReplayCursor(parseCapture(encoded(t)));
    expect(cursor.capture.note).toBeUndefined();
    expect(cursor.reader.axes[1].value).toBe(-1.2e-7);
    expect(cursor.reader.buttons[0].held).toBe(false);
    cursor.advance(1);
    expect(cursor.reader.buttons[0]).toMatchObject({ level: 0.25, held: true });
    const legacy = new ReplayCursor(parseCapture(t.csv()));
    expect(legacy.capture.note).toContain('50%');
    expect(legacy.reader.buttons[0].held).toBe(true);
    t.startCapture(); t.gamepad(pad, 40); t.capturing = false;
    expect(new ReplayCursor(parseCapture(encoded(t))).reader.buttons[0].held).toBe(true);
    expect(parseCapture(game + '0,Gamepad,,0 1\n').frames).toHaveLength(1);
    expect(parseCapture(game + '0,Gamepad,-1 1,').frames).toHaveLength(1);
  });

  it('opens raw and descriptor-backed tester files, including files in either order', async () => {
    const csv = usb + '52,1,af 00\n100,1,A2 ff\n';
    const raw = new ReplayCursor(parseCapture(csv));
    expect(raw.capture.note).toMatch(/Raw USB/);
    expect(raw.reader.packets.get(1)?.bytes).toEqual(Uint8Array.of(0xaf, 0x00));
    expect(raw.reader.axes).toHaveLength(0);
    const files = [new File([descriptor], 'descriptor.json'), new File(['\uFEFF' + csv], 'test.csv')];
    for (const pair of [files, [...files].reverse()]) {
      const opened = await openCapture(pair);
      const playback = new ReplayCursor(opened.capture);
      expect(opened.name).toBe('test.csv');
      expect(playback.reader.axes[0].value).toBe(175);
      expect(playback.duration).toBe(48);
      playback.advance(1);
      expect(playback.reader.buttons[7].held).toBe(true);
    }
    await expect(openCapture([files[0]])).rejects.toThrow();
    await expect(openCapture([files[1], files[1]])).rejects.toThrow();
  });

  it('handles input monitor CSV with physical, logical and service reports', () => {
    const input = new Uint8Array(63);
    input[0] = 0x43; input[1] = 0x07;
    input[16] = 1; input[0x2e] = 0xa5; input[0x2f] = 8;
    const recording = 'time_ms,report_id,length,hex_data\r\n10,1,63,' + hex(input) + '\r\n12,8,5,13 02 01 ff 00';
    const player = new ReplayCursor(parseCapture(recording));
    expect(player.reader.buttons[0].held).toBe(true);
    expect(player.reader.axes[0].value).toBe(0x743);
    expect(player.monitor?.snapshot().lines.has(4)).toBe(true);
    player.advance(1);
    expect(player.monitor?.service.encoders?.values).toEqual([255]);
    player.advance(0);
    expect(player.monitor?.service.encoders).toBeUndefined();
  });

  it('bounds work and memory while seeking across the largest tester file', () => {
    const player = new ReplayCursor(parseCapture(usb + '0,1,01 00\n'.repeat(10000), descriptor));
    expect(player.advance(9999)).toBe(false);
    expect(player.index).toBe(256);
    expect(player.position(0)).toBe(9999);
    while (!player.advance(9999)) { /* successive display frames */ }
    expect(player.reader.frames).toBe(10000);
    expect(() => parseCapture(usb + '0,1,01 00\n'.repeat(10001))).toThrow(/10001/);
  });

  it('refuses truncated or ambiguous layouts, unexpected IDs, non-numeric data, time reversals and malformed recordings', () => {
    for (const text of ['', 'other', usb, usb + '-1,1,01', usb + '0,1,1', usb + '0,1,01 ef 1g', usb + '0,256,00',
      usb + '1,1,42\n0,1,20', usb + '0,1,ff,'.repeat(100), usb + '0,1,' + 'ff '.repeat(1024) + 'ff',
      game + '0,Gamepad,1.2,0', game + '0,Gamepad,NaN,0', game + '0,Gamepad,,', game + '0,Gamepad,0,0\n2,Gamepad,0 1,0',
      'time_ms,report_id,length,hex_data\n0,1,1,00', 'VKB Unleashed input 1 {}\n' + usb + '0,1,00'])
      expect(() => parseCapture(text)).toThrow();
    for (const invalid of ['{}', '[]', '{', descriptor.replace('8989', '1'), descriptor.replace('"reportId":1', '"reportId":7'),
      descriptor.replace('"reportSize":8', '"reportSize":-1'), descriptor.replace('"usages":[65584]', '"usages":"1"'),
      JSON.stringify({ vendorId: 0x231d, collections: [...collections, ...collections] })])
      expect(() => parseCapture(usb + '0,1,01 00', invalid)).toThrow();
    expect(() => parseCapture(usb + '0,1,00', descriptor)).toThrow('descriptor');
  });
});
