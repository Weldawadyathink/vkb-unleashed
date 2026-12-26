import { describe, expect, it } from 'vitest';
import { demoBlock } from './mock';
import { field, checkValues } from './testFields';
import { fixSettings, idSettings, keyboardMode, keySettings, mouseSettings, pointFields, povBase, povOutput, povSettings,
  pulseSettings, SCREEN_POINTS, screenSettings, trimSettings, usbSettings } from './device';
import { matrixSettings, spiSettings } from './ports';
import { moduleBase, moduleSettings, moduleSlot, moduleSummary, moduleWarnings, portWarnings,
  serialSettings, swapModules } from './modules';
import { importSettings } from './draft';
import { transferRefusal } from './block';
import { freeLine } from './chart';
import { assignOutput, keyboardShortcut } from './outputs';
import { changedAssignments, reviewIssues } from './review';

describe('controller and interface settings', () => {
  it('round trips each selectable value for USB, keys, ports, timing and trim', () => {
    const b = demoBlock();
    for (const fields of [usbSettings(b), idSettings, keySettings, pulseSettings, trimSettings, fixSettings, spiSettings(b),
      matrixSettings, serialSettings(1), mouseSettings, screenSettings]) checkValues(b, fields);
  });
  it('changes keyboard type without affecting poll rate or other USB interfaces', () => {
    const b = demoBlock();
    b[0x1c] = 0xe5;
    keyboardMode.write(b, 2);
    expect(b[0xb]).toBe(0x5d);
    expect(b[0x1c]).toBe(0xed);
    keyboardMode.write(b, 1);
    expect(b[0x1c]).toBe(0xe5);
    keyboardMode.write(b, 0);
    expect(b[0xb]).toBe(0x59);
  });
  it('preserves split FA fields and other bits in the trim and key delay byte', () => {
    const b = demoBlock();
    b[0x327] = 0x10;
    field(trimSettings, 'Trim time').write(b, 7);
    field(keySettings, 'Modifier delay').write(b, 3);
    expect(b[0x327]).toBe(0xf3);
    field(fixSettings, 'FA0 mode').write(b, 3);
    field(pulseSettings, 'Tempo threshold').write(b, 7);
    expect(b[0xf] & 16).toBe(16);
    expect(b[0x1a]).toBe(0xf2);
    field(fixSettings, 'FA1 transition').write(b, 5);
    expect([...b.slice(0x18, 0x1a)]).toEqual([0x82, 2]);
  });
  it('keeps all seven screen points independent of the screen size and second axis bank', () => {
    const b = demoBlock();
    b[0x61a] = 0x42;
    screenSettings[0].write(b, 3840); screenSettings[1].write(b, 2160);
    for (let i = SCREEN_POINTS - 1; i >= 0; i--) {
      const [x, y] = pointFields(i);
      x.write(b, i + 0xabc); y.write(b, i + 0xdef);
    }
    expect([...b.slice(0x2d, 0x30)]).toEqual([0xbc, 0xfa, 0xde]);
    for (let i = 0; i < SCREEN_POINTS; i++) expect(pointFields(i).map(f => f.read(b))).toEqual([i + 0xabc, i + 0xdef]);
    expect(b[0x61a]).toBe(0x42);
    expect(screenSettings.map(f => f.read(b))).toEqual([3840, 2160, 1]);
    expect(() => pointFields(7)).toThrow();
    expect(() => screenSettings[1].write(b, 4096)).toThrow();
  });
  it('handles the split hat output, dead zone scales, axis restrictions and indirect button targets', () => {
    const b = demoBlock();
    expect(povBase(2)).toBe(0x600);
    expect(() => povBase(4)).toThrow();
    const main = (label: string, value: number) => field(povSettings(b, 0).main, label).write(b, value);
    expect(povSettings(b, 0).axes.map(f => f.read(b))).toEqual([1, 1, 5, 0, 6, 0, 50, 0]);
    main('Hat output', 4);
    expect(povOutput(b, 0)).toBe(4);
    expect(field(povSettings(b, 0).axes, 'Dead zone (%)').read(b)).toBe(10);
    main('Hat output', 1); main('First button', 121);
    expect(freeLine(b, () => false)).toBe(120);
    main('Hat output', 3);
    checkValues(b, povSettings(b, 0).main);
    main('POV type', 5);
    expect(povOutput(b, 0)).toBe(0);
    expect(b[0x34] & 128).toBe(0);
    expect(b[0x35]).toBe(0x2c);
  });
  it('can import and inspect a profile without letting it disable configuration access', () => {
    const b = demoBlock(), foreign = b.slice();
    foreign[0xb] |= 2; foreign[0x32e] = 0x66; foreign[0x32d] = 14;
    expect(transferRefusal(b, foreign)).toMatch(/interface/);
    for (const mode of ['preserve', ['options']] as const) {
      const copy = importSettings(b, foreign, mode === 'preserve' ? mode : [...mode]);
      expect(transferRefusal(b, copy)).toBeNull();
      expect(copy[0x32e]).toBe(b[0x32e]);
      expect(copy[0x32d]).toBe(b[0x32d]);
    }
  });
});

describe('module bindings and conflict review', () => {
  it('reads the documented SCG record and verifies both banks', () => {
    const b = demoBlock();
    expect(moduleSummary(b, 0)).toMatchObject({ name: 'SCG', address: '17.11', port: 2, axes: 4,
      first: 2, count: 4, start: 9, end: 40, firstLed: 10, leds: 2 });
    expect([0, 1, 2, 3].map(i => moduleSlot(0, i).map(f => f.read(b)))).toEqual([[1, 5], [1, 6], [4, 3], [5, 3]]);
    const fields = moduleSettings(0);
    checkValues(b, [...fields.connection, ...fields.resources, ...moduleSlot(0, 7)]);
    field(fields.resources, 'Axis count').write(b, 8);
    field(fields.resources, 'Register count').write(b, 16);
    const [role, axis] = moduleSlot(0, 1);
    axis.write(b, 16);
    expect(b[0x339]).toBe(0xe9);
    expect(role.read(b)).toBe(1);
    expect(moduleSummary(b, 0)).toMatchObject({ port: 2, count: 16, axes: 8, firstLed: 10, leds: 2 });
    expect(moduleWarnings(b).join(' ')).toMatch(/past line/);
  });
  it('limits reordering to module records and finds range, bus, and address overlaps', () => {
    const b = demoBlock();
    swapModules(b, 0, 7);
    expect(moduleSummary(b, 7).type).toBe(8);
    expect(moduleSummary(b, 0).type).toBe(0);
    expect(() => swapModules(b, 7, 8)).toThrow();
    swapModules(b, 0, 7);
    expect(b).toEqual(demoBlock());
    b.copyWithin(moduleBase(1), moduleBase(0), moduleBase(1));
    expect(moduleWarnings(b)).toHaveLength(3);
    field(spiSettings(b), 'SPI1 mode').write(b, 2);
    serialSettings(2)[0].write(b, 1);
    expect(portWarnings(b)[0]).toMatch(/USART3/);
  });
  it('reports newly introduced interface conflicts and describes actual assignment changes', () => {
    const before = demoBlock(), b = before.slice();
    keyboardShortcut(b, 9, 4, 5);
    expect(reviewIssues(before, b)).toEqual([expect.stringMatching(/virtual keyboard/)]);
    expect(changedAssignments(before, b)).toEqual([{ n: 10, from: 'Button 1', to: 'Left Ctrl + Left Alt + A' }]);
    keyboardMode.write(b, 1);
    expect(reviewIssues(before, b)).toEqual([]);
    assignOutput(b, 33, 'mouse');
    expect(reviewIssues(before, b)).toEqual([expect.stringMatching(/Mouse/)]);
    expect(reviewIssues(b, b)).toEqual([]);
  });
});
