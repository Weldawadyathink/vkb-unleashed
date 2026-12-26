import { describe, expect, it } from 'vitest';
import { hatDirection, hatName, reportFormats } from './hidFields';
import { ReportMonitor } from './input';
import { parseCapture, ReplayCursor, saveReplay } from './replay';
import { Tester } from './tester';

const degree: HIDReportItem = {
  unitSystem: 'english-rotation', unitFactorLengthExponent: 1, unitExponent: -2,
  physicalMinimum: 0, physicalMaximum: 35999, logicalMinimum: 0, logicalMaximum: 35999,
};
function descriptor(values: HIDReportItem = degree): HIDCollectionInfo[] {
  return [{ usagePage: 1, usage: 4, inputReports: [{ reportId: 1, items: [
    { reportSize: 8, reportCount: 32, isConstant: true },
    { reportSize: 16, reportCount: 4, hasNull: true, usages: [0x10039], ...values },
    { reportSize: 8, reportCount: 23, isConstant: true },
  ] }] }];
}
const packet = (value: number) => {
  const data = new Uint8Array(63);
  data.fill(255, 32, 40);
  new DataView(data.buffer).setUint16(36, value, true);
  return data;
};

describe('descriptor-based POV hats', () => {
  it('tracks the full value, directions, null transitions and degree scale in both monitors', () => {
    const formats = reportFormats(descriptor());
    const editor = new ReportMonitor(formats), tester = new Tester('USB', formats);
    let time = 0;
    for (const [raw, name, direction] of [
      [65535, 'Centre', 8], [9000, '90° · 9000', 2], [9016, '90.16° · 9016', 2],
      [18000, '180° · 18000', 4], [35999, '359.99° · 35999', 0], [36000, 'Centre', 8], [65535, 'Centre', 8],
    ] as const) {
      const data = packet(raw);
      editor.accept(1, data, ++time);
      tester.usb(1, data, time);
      const snap = editor.snapshot();
      expect(snap.hats).toEqual([8, 8, direction, 8]);
      expect(snap.hatLabels).toEqual(['Centre', 'Centre', name, 'Centre']);
      expect(tester.hats).toEqual(snap.hatLabels);
    }
    expect(tester.recent().map(e => e.change)).toEqual(['Centre', '359.99° · 35999', '180° · 18000', '90.16° · 9016', '90° · 9000']);
    expect(editor.recent().map(e => editor.hatLabel(e.control - 1, e.value))).toEqual(tester.recent().map(e => e.change));
  });

  it('does not keep the last direction visible or invent a release on a short report', () => {
    const monitor = new ReportMonitor(reportFormats(descriptor()));
    monitor.accept(1, packet(9000), 1);
    monitor.accept(1, packet(9000).subarray(0, 37), 2);
    expect(monitor.snapshot().hatLabels[2]).toBe('—');
    expect(monitor.snapshot().hats[2]).toBe(8);
    monitor.accept(1, packet(9000), 3);
    expect(monitor.snapshot().hatLabels[2]).toBe('90° · 9000');
    expect(monitor.recent()).toHaveLength(1);
  });

  it('converts radians and leaves missing, compound or inconsistent angular units as raw positions', () => {
    const item: HIDReportItem = { ...degree, unitSystem: 'si-rotation', unitExponent: -6, physicalMaximum: 3141593, logicalMaximum: 1000 };
    for (const [values, expected, direction] of [[item, '90° · 500', 2], [{ ...item, unitFactorTimeExponent: -1 }, '500', 8],
      [{ ...item, unitSystem: 'none' }, '500', 8], [{ ...item, unitExponent: 12 }, '500', 8],
      [{ ...item, physicalMaximum: 0 }, '500', 8]] as const) {
      const f = reportFormats(descriptor(values))[0].fields[0];
      expect(hatName(500, f.low, f.high, f.angle)).toBe(expected);
      expect(hatDirection(500, f.low, f.high, f.angle)).toBe(direction);
    }
    expect(hatName(2, 1, 4)).toBe('E');
    expect(hatName(0, 1, 8)).toBe('Centre');
  });

  it('retains a hat descriptor in portable replay and when opening a workspace CSV with JSON', () => {
    const collections = descriptor(), formats = reportFormats(collections);
    const monitor = new ReportMonitor(formats), tester = new Tester('USB', formats);
    monitor.startCapture();
    tester.startCapture();
    for (const [time, value] of [0, 16, 32, 65535].entries()) {
      tester.usb(1, packet(value), time);
      monitor.accept(1, packet(value), time);
    }
    tester.capturing = false;
    const replay = new TextDecoder().decode(saveReplay(tester, collections));
    const json = JSON.stringify({ vendorId: 0x231d, productId: 1, collections });
    const extra = parseCapture(monitor.csv() + '\r\n4,8,5,13 02 01 ff 00', json);
    expect(extra.note).toContain('Additional reports');
    const service = new ReplayCursor(extra);
    service.advance(4);
    expect(service.monitor?.packets.get(8)?.bytes).toEqual(Uint8Array.of(19, 2, 1, 255, 0));
    for (const saved of [parseCapture(replay), parseCapture(monitor.csv(), json)]) {
      const cursor = new ReplayCursor(saved);
      cursor.advance(3);
      expect(cursor.reader.hats[2]).toBe('Centre');
      cursor.advance(1);
      expect(cursor.reader.hats[2]).toBe('0.16° · 16');
      if (saved.workspace) expect(cursor.monitor?.snapshot().hatLabels[2]).toBe('0.16° · 16');
    }
  });
});
