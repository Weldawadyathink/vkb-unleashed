import { describe, expect, it } from 'vitest';
import { parseCapture } from './replay';
import { describeInterface, descriptorLayout, loadDescriptor, MAX_DESCRIPTOR_FILE, saveDescriptor } from './usbDescriptor';

const report = (reportCount = 128, reportId = 89) => ({ reportId, items: [{ reportCount, reportSize: 8 }] });
const data = (collections: HIDCollectionInfo[], productId = 0x200) => ({ vendorId: 0x231d, productId, collections });
const config = { usagePage: 0xff00, usage: 3, featureReports: [report()] };
const link = { outputReports: [report(63, 88)] };
const json = (v: Uint8Array) => new TextDecoder().decode(v);

describe('USB interfaces', () => {
  it('discards names, custom properties and strings and still decodes matching USB CSV files', () => {
    const item = { reportSize: 8, reportCount: 1, usages: [0x10030], logicalMinimum: 0,
      logicalMaximum: 255, isArray: false, isAbsolute: true, strings: ['private control'] };
    const source = { ...data([{ usagePage: 1, usage: 4, type: 1, children: [config],
      inputReports: [{ reportId: 1, items: [item] }], ...link }]),
      productName: 'secret', serial: 'private serial', inputs: [[1, 2]], reports: [{ id: 3, bytes: 79 }] };
    const bytes = saveDescriptor(source);
    expect(json(bytes)).not.toMatch(/private|strings|secret|serial|inputs|productName|"reports"/);
    expect(saveDescriptor(loadDescriptor(JSON.stringify(source)))).toEqual(bytes);
    const saved = loadDescriptor(json(bytes));
    expect(saved).toMatchObject({ vendorId: 0x231d, productId: 512 });
    const result = describeInterface(saved);
    expect(result).toMatchObject({ title: 'Configuration', match: true, link: true });
    expect(result.rows).toMatchObject([
      { kind: 'input', bits: 8, depth: 0 }, { kind: 'output', bits: 504 }, { kind: 'feature', bits: 1024, depth: 1 },
    ]);
    const capture = parseCapture('time_ms,report_id,hex_data\n1,1,34\n', json(bytes));
    expect(capture.formats[0].fields).toMatchObject([{ name: 'X', high: 255, low: 0 }]);
  });

  it('uses the actual complete report size regardless of saved summaries and rounded bytes', () => {
    const legacy = { ...data([{ ...config, featureReports: [{ reportId: 89, items: [{ reportSize: 1, reportCount: 1023 }] }],
      children: [config] }]), reports: [{ id: 89, bytes: 128 }] };
    const result = describeInterface(loadDescriptor(JSON.stringify(legacy)));
    expect(result.match).toBe(false);
    expect(result.detail).toContain('128-byte');
    expect(result.detail).toContain('1023 bits instead of 1024');
    expect(describeInterface(data([config, config])).detail).toContain('More than one');
    expect(result.rows.map(r => r.bits)).toEqual([1023, 1024]);
    expect(describeInterface(data([config, config])).match).toBe(false);
    expect(describeInterface(data([{ ...config, children: [config] }])).match).toBe(true);
    expect(describeInterface(data([{ inputReports: [report()] }])).title).toBe('Input interface');
    expect(describeInterface(data([{ featureReports: [{ reportId: 89 }] }])).rows[0].bits).toBeUndefined();
    expect(describeInterface(data([{ featureReports: [{ reportId: 89, items: [{ reportSize: 0xffffffff, reportCount: 0xffffffff }] }] }])).rows[0].bits).toBeUndefined();
    expect(describeInterface(data([config], 0)).match).toBe(false);
  });

  it.each([0x0915, 0x0916, 0x0911, 0x0912, 0x0913])('keeps controller and bootloader paths separate for %i', pid => {
    const loader = data([{ ...link, featureReports: [report(272)] }], pid);
    expect(describeInterface(loader)).toMatchObject({ match: pid >= 0x0915, link: false });
    expect(describeInterface(data([config], pid)).match).toBe(false);
    if (pid < 0x0915) expect(describeInterface(loader).detail).toContain('unsupported');
  });

  it('enforces limits throughout an untrusted file and rejects malformed report values', () => {
    const deep: HIDCollectionInfo = {};
    let c = deep;
    for (let i = 0; i < 16; i++) c = (c.children = [{}])[0];
    const badItems = [null, { reportSize: 8.5 }, { usages: ['secret'] }, { reportCount: -1 }, { isRange: 1 },
      { usageMaximum: 0x100000000 }, { usages: Array(32769).fill(0) }];
    for (const value of [null, { collections: [] }, { ...data([]), vendorId: 123 }, data([], 65536), data([], -1),
      data([deep]), data(Array(257).fill({})), data([{ usagePage: -1 }]), data([{ children: 3 } as unknown as HIDCollectionInfo]),
      data([{ inputReports: Array(513).fill(report()) }]), data([{ inputReports: [{ reportId: 256 }] }]),
      data([{ inputReports: [{ items: Array(4097).fill({}) }] }]),
      ...badItems.map(item => data([{ featureReports: [{ items: [item as HIDReportItem] }] }]))])
      expect(() => descriptorLayout(value)).toThrow(/descriptor/);
    expect(() => loadDescriptor('not JSON')).toThrow(/descriptor/);
    expect(() => loadDescriptor(' '.repeat(MAX_DESCRIPTOR_FILE + 1))).toThrow(/1 MiB/);
  });
});
