import { describe, expect, it } from 'vitest';
import { NG_PAIR } from './block';
import { logicBase, logicExtension, setLogicType } from './logic';
import { filterReport, reportCsv } from './report';
import { ngAdvanced, ngAxis, ngContact, ngCurve, ngLayer, ngOutput, ngVirtual } from './v20';
import { setNgFunction } from './v20Buttons';
import { ngDemo } from './v20Demo';
import { ngDeviceReport } from './v20Report';
import { ngUnitFields } from './v20Units';

describe('V20 device report', () => {
  it('groups the three records and follows direct Shift routes without guessing a stateful output', () => {
    const { name, data } = ngDemo();
    const original = data.slice();
    const demo = ngDeviceReport(name, data, original);
    expect(demo).toMatchObject({ name, firmware: '2.20.C', format: 'V20' });
    expect(demo.buttons).toHaveLength(128);
    expect(demo.axes).toHaveLength(32);
    expect(demo.logic).toHaveLength(30);
    expect(demo.buttons[3]).toMatchObject({ control: 'Unit 1 · Button 4', physical: 'Momentary button', virtual: 'Momentary button',
      normal: 'Auto · 4', logical: 'Auto · 4', shift1: 'Auto · 26 · Line 26', shift2: '', changed: false });
    expect(demo.buttons[4].details).toContain('Encoder type');
    expect(demo.buttons[5].normal).toBe('Pair with 5');
    expect(demo.logic[0]).toMatchObject({ operation: 'AND · 2', output: 'Virtual 25', changed: false });
    expect(demo.axes[0]).toMatchObject({ usage: 'HID index 0 · X', sensor: 'Virtual 1 · Unit 1 · Axis 1', precision: '12 bit',
      deadzone: '0.5% / 0%', curve: 'Curve 1', active: true });
    expect(data).toEqual(original);
    setNgFunction(data, 'layer', 25, 'tempo');
    data[ngOutput(25)] = 0x80 | 61;
    const report = ngDeviceReport(name, data, original);
    expect(report.buttons[3].shift1).toBe('Virtual · Tempo · Line 26');
    expect(report.buttons[25].logical).toBe('Button 62');
    expect(report.buttons[25].details).toContain('Tempo type');
    expect(filterReport(report, 'edited', '', ['buttons']).buttons.map(x => x.number)).toEqual([4, 26]);
    ngAdvanced.write(data, 0);
    const bypass = ngDeviceReport(name, data, original);
    expect(bypass.buttons[3].shift1).toBe('Button 62 · Line 26');
    expect(bypass.buttons[25].virtual).toBe('Bypassed · Tempo');
  });

  it('tracks V20 axis, unit, curve, logic and paired record changes independently of standard offsets', () => {
    const { data } = ngDemo();
    const original = data.slice();
    data[logicExtension(0)] ^= 1;
    data[ngContact(5) + 2] ^= 2;
    data[ngCurve(0) + 3]++;
    data.set([63, 128 | 12, 13, 11], ngAxis(31));
    data[ngVirtual(31) + 5] = 64;
    data[ngVirtual(31) + 3] = 10;
    const f = ngUnitFields(1);
    f.type.write(data, 1); f.buttons.write(data, 2); f.button.write(data, 2);
    setLogicType(data, 29, 1);
    data[logicBase(29, data) + 5] |= 32;
    const changed = filterReport(ngDeviceReport('Demo', data, original), 'edited', '', ['buttons', 'axes', 'logic']);
    expect(changed.buttons.map(b => b.number)).toEqual([2, 3, 5, 6]);
    expect(changed.buttons[0].control).toBe('Unit 1 · Button 2 / Unit 2 · Button 1');
    expect(changed.axes.map(a => a.number)).toEqual([1, 2, 32]);
    expect(changed.axes[2]).toMatchObject({ precision: '13 bit', mode: 'Reversed source', anti: '1.1%',
      sensor: 'Virtual 32', deadzone: 'Paired with 11 / 0%' });
    expect(changed.logic.map(l => l.number)).toEqual([30]);
    expect(changed.logic[0].options).toContain('Invert result');
    const rows = reportCsv(changed).trim().split('\r\n');
    expect(rows[0]).toContain('"Virtual function","Logical output"');
    expect(rows.slice(1).every(line => line.split('","').length === 16)).toBe(true);
    expect(rows.at(-1)).toContain('Invert result');
  });

  it('handles stored unknown records without editing them or using adjacent data as a destination', () => {
    const b = ngDemo().data;
    b[ngContact(3) + 1] = 249;
    b[ngLayer(4)] = 112;
    const report = ngDeviceReport('Offline', b, b);
    expect(report.buttons[3].shift1).toBe('Stored destination 250');
    expect(report.buttons[4].virtual).toBe('Virtual SubShift');
    expect(() => ngDeviceReport('', b.slice(0, -1), b)).toThrow(/V20/);
    for (let seed = 0; seed < 8; seed++) {
      const bytes = Uint8Array.from({ length: NG_PAIR }, (_, n) => (n * 73 + seed * 49) & 255);
      const copy = bytes.slice();
      expect(ngDeviceReport('Unrecognized values', bytes, b).buttons).toHaveLength(128);
      expect(bytes).toEqual(copy);
    }
  });
});
