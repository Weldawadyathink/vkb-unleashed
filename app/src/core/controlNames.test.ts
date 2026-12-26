import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { controlNameFile, loadNames, nameChanges, readControlNameFile, saveNames } from './controlNames';
import { chartFits } from './chart';
import { assignments } from './assignments';
import { demoBlock } from './mock';
import { deviceReport, reportCsv } from './report';
import { wiring } from './wiring';

const names = new Map([[128, '弾薬 · Ω'], [10, '  Main trigger  '], [1, 'Throttle, left']]);
const encode = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const file = (names: unknown) => encode({ format: 'vkb-unleashed-control-names', version: 1, names });

describe('local control names', () => {
  it('exports only the names in contact order and supports all 128 lines', () => {
    const saved = controlNameFile(names);
    expect(JSON.parse(new TextDecoder().decode(saved))).toEqual({
      format: 'vkb-unleashed-control-names', version: 1,
      names: [{ line: 1, name: 'Throttle, left' }, { line: 10, name: 'Main trigger' }, { line: 128, name: '弾薬 · Ω' }],
    });
    const all = new Map(Array.from({ length: 128 }, (_, i) => [i + 1, '語'.repeat(48)] as const));
    expect(readControlNameFile(controlNameFile(all))).toEqual(all);
    expect(nameChanges(names, new Map([[1, 'Throttle, left'], [3, 'Added']]))).toEqual([3, 10, 128]);
  });

  it('rejects duplicate, invalid, oversized and misleading entries before applying any changes', () => {
    const row = { line: 5, name: 'Fire' };
    for (const input of [null, 3, {}, [null], [row, row], [{ line: 0, name: 'a' }], [{ line: 129, name: 'a' }],
      [{ line: 1.2, name: 'a' }], [{ line: '12', name: 'x' }], [{ ...row, name: '   ' }],
      [{ ...row, name: 'x'.repeat(49) }], [{ ...row, name: 'x\n' }], [{ ...row, name: 'Test\u202e' }]])
      expect(() => readControlNameFile(file(input))).toThrow();
    for (const invalid of [new Uint8Array(65537), new Uint8Array([255]), encode({ names: [row] })])
      expect(() => readControlNameFile(invalid)).toThrow();
  });

  it('preserves detected keys, module ownership, assignments, output safety and the underlying profile', () => {
    const b = demoBlock(), before = b.slice(), usb = new Map([[10, 'Device label']]);
    const raw = wiring(b, undefined, usb);
    const mapped = wiring(b, undefined, usb, undefined, new Map([[10, '=Game fire'], [128, 'Custom 128']]));
    expect(mapped.get(10)).toMatchObject({ key: raw.get(10)?.key, owner: raw.get(10)?.owner, name: '=Game fire', detected: 'Device label' });
    expect(chartFits(mapped)).toBe(true);
    const rows = assignments(b, before, mapped);
    expect(rows[9].text).toContain('device label');
    expect(rows[9].text).toContain('game fire');
    expect(rows[127]).toMatchObject({ active: true, changed: false });
    const report = deviceReport('Demo', b, before, mapped);
    expect(reportCsv(report)).toContain('"\'=Game fire"');
    expect(usb.get(10)).toBe('Device label');
    expect(b).toEqual(before);
  });

  it('isolates local controllers and refuses to overwrite newer names in another tab', async () => {
    const key = 'demo:unit-a';
    const before = await loadNames(key);
    const saved = await saveNames(key, before, names);
    expect(saved.get(10)).toBe('Main trigger');
    expect(await loadNames(key)).toEqual(saved);
    expect((await loadNames('device:unit-a')).size).toBe(0);
    await expect(saveNames(key, before, new Map([[2, 'New']]))).rejects.toThrow(/another window/);
    await expect(saveNames(key, saved, new Map([[2, '\tBad']]))).rejects.toThrow();
    expect(await loadNames(key)).toEqual(saved);
    await saveNames(key, saved, new Map());
    expect((await loadNames(key)).size).toBe(0);
  });
});
