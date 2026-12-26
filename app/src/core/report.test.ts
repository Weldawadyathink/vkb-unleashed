import { describe, expect, it } from 'vitest';
import { rowSends } from './chart';
import { logicBase, setLogicType } from './logic';
import { demoBlock, MockStick } from './mock';
import { extensionEntry, owners, physicalOwner, referencedLines } from './physical';
import { deviceReport, filterReport, reportCsv } from './report';
import { logicalAxisBase, logicalEntry, physicalEntry } from './schema';
import { wiring } from './wiring';

describe('portable assignment report', () => {
  it('searches every section and filters changed settings against the original block', () => {
    const original = demoBlock(), b = original.slice();
    b[logicalEntry(9)] = 0x80 | 65;
    b[logicalAxisBase(15)] ^= 64;
    setLogicType(b, 29, 1);
    b[logicBase(29) + 5] |= 32;
    const report = deviceReport('Test', b, original, wiring(b, 0x0200));
    expect(report.buttons).toHaveLength(128);
    expect(report.axes).toHaveLength(16);
    expect(report.logic).toHaveLength(30);
    const changes = filterReport(report, 'edited', '', ['buttons', 'axes', 'logic']);
    expect(changes.buttons).toMatchObject([{ number: 10, control: 'Trigger 1', logical: 'Button 66' }]);
    expect(changes.axes).toMatchObject([{ number: 16, mode: expect.stringContaining('Inverted') }]);
    expect(changes.logic).toMatchObject([{ number: 30, output: 'No output', options: expect.stringContaining('Invert result') }]);
    expect(filterReport(report, 'used', '  tRIGGer ', ['buttons']).buttons.map(r => r.number)).toEqual([9, 10]);
    expect(filterReport(report, 'used', 'Trigger', ['axes']).buttons).toHaveLength(0);
    expect(filterReport(report, 'used', '', ['axes']).axes.length).toBeLessThan(16);
  });

  it('keeps USB text quoted and prevents a controller label from becoming a spreadsheet formula', () => {
    const b = demoBlock();
    for (const prefix of ['=', '-', '+', '@', '＝', '＋', '＠', '－']) {
      const label = '\t ' + prefix + 'do("hi",1)\r\n"quote"';
      const report = deviceReport('name', b, b, new Map([[1, { name: label, owner: 'Test', key: 'one' }]]));
      const csv = reportCsv(filterReport(report, 'all', 'quote', ['buttons']));
      expect(csv.startsWith('\ufeff')).toBe(true);
      expect(csv.split('\r\n')).toHaveLength(3);
      expect(csv).toContain('"\'' + prefix + 'do(""hi"",1)  ""quote""","Test"');
      expect(report.buttons[0].control).toBe(label);
    }
  });

  it('handles unknown fields and outlying pair headers in untrusted profiles', () => {
    const b = demoBlock();
    let seed = 11;
    for (let n = 0; n < 36; n++) {
      for (let i = 0; i < b.length; i++) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        b[i] = seed >>> 24;
      }
      const before = b.slice();
      expect(reportCsv(deviceReport('Unknown', b, b, new Map())).split('\r\n')).toHaveLength(176);
      expect(owners(b)).toEqual(Int16Array.from({ length: 128 }, (_, i) => physicalOwner(b, i)));
      expect(b).toEqual(before);
    }
  });
});

describe('encoder routes', () => {
  it('resolves two directions, ignores disabled Shift routes and never treats a continuation as an encoder header', () => {
    const b = demoBlock(), at = physicalEntry(0), ext = extensionEntry(0);
    b.set([0x63, 126, 126, 126], at);
    expect(rowSends(b, 1, 1)).toMatchObject({ text: 'Button 127', via: 127 });
    expect(rowSends(b, 2, 2)).toMatchObject({ text: 'Button 128', via: 128 });
    expect(rowSends(b, 3)).toMatchObject({ text: 'Button 25', via: 3 });
    expect(referencedLines(b).has(100)).toBe(false);
    b.set([0x63, 112], at + 2);
    expect(rowSends(b, 2, 1).via).toBe(101);
    expect(rowSends(b, 1, 2).via).toBe(113);
    expect(referencedLines(b).has(100)).toBe(true);
    b[ext] = 2;
    expect(rowSends(b, 2, 1).via).toBe(128);
    expect(referencedLines(b).has(100)).toBe(true);
    b[at + 1] = 255;
    expect(rowSends(b, 1).text).toBe('nothing');
    expect(referencedLines(b).has(1)).toBe(false);
    b[physicalEntry(127)] = 0x63;
    expect(rowSends(b, 128).text).toBe('Incomplete encoder');
  });

  it('reports trimmer axes and multipliers without sending synthetic buttons or Shift', () => {
    const b = demoBlock();
    b.set([0x61, 0x8a - 1, 0x49, 0xbd - 1], physicalEntry(0));
    expect(rowSends(b, 1).text).toBe('Trim axis 3 · ×2');
    expect(rowSends(b, 2).trimAxis).toBe(3);
    b[extensionEntry(0)] = 0x80;
    expect(rowSends(b, 1, 2).text).toBe('Trim axis 14 · slot 4 · unset');
    expect(rowSends(b, 2, 2).trimAxis).toBe(14);
    const mock = new MockStick({ block: b });
    mock.held.add(2);
    const samples = new Map<number, Uint8Array>();
    const stop = mock.onInput((id, bytes) => samples.set(id, bytes));
    stop();
    expect(samples.get(1)?.[44]).toBe(0);
    expect(samples.get(1)?.[47]).toBe(2);
    expect(samples.get(12)?.some(Boolean)).toBe(false);
  });
});
