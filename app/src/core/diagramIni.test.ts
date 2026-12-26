import { describe, expect, it } from 'vitest';
import { bindingRows, editBinding, emptySheet, layerAction } from './bindings';
import { applyDiagram, DIAGRAM_LIMIT, diagramExport, previewDiagram, readDiagram } from './diagramIni';
import { unicodeIniFile } from './iniText';
import { demoBlock } from './mock';
import { deviceReport } from './report';
import { ngDemo } from './v20Demo';
import { ngDeviceReport } from './v20Report';
import { wiring } from './wiring';

const bytes = (text: string) => new TextEncoder().encode(text);
const b = demoBlock();
const rows = bindingRows(deviceReport('EVO', b, b, wiring(b, 0x200)));
const trigger = rows.find(row => row.kind === 'Line' && row.number === 10)!;
const sheet = editBinding({ ...emptySheet(), title: 'Private title', notes: 'Notes' }, trigger.routes[0], 'Fire');

describe('VKBDevCfg diagram INI labels', () => {
  it('keeps the older seven sections separate and ignores identifiers and font settings', () => {
    const file = readDiagram(bytes('[Font]\nName=Arial\n[DevID]\nDevID=private\nLine1=Wrong\n' +
      Array.from({ length: 7 }, (_, i) => '[Diagram' + (i ? i + 1 : '') + ']\nLine10="Action=' + (i + 1) + '"\n').join('') +
      '[Axes]\nAxis16=Extra\nAxis1=Pitch\n'));
    expect(file.diagrams.size).toBe(7);
    expect(file.diagrams.get(1)).toEqual(new Map([[10, 'Action=1']]));
    const preview = previewDiagram(rows, sheet, file, 7, 2, 'guide', false);
    expect(preview).toHaveLength(1);
    const next = applyDiagram(sheet, preview, new Set(['Line10']));
    expect(next.actions['b10.2']).toMatchObject({ action: 'Action=7' });
    expect(next.actions['b10.0'].action).toBe('Fire');
    expect(sheet.actions['b10.2']).toBeUndefined();
    expect(next.notes).toBe(sheet.notes);
  });

  it('keeps axis numbers fixed while translating shifted physical lines only on request', () => {
    const file = readDiagram(bytes('[diagram]\nline1=One\nline11=Trigger\nLine128=Last\n[AXES]\nAxis1=Pitch'));
    const entries = previewDiagram(rows, sheet, file, 1, 0, 'shifted', true);
    expect(entries.map(e => e.route?.key)).toEqual([undefined, 'b10.0', 'b127.0', 'a1']);
    expect(entries[0].issue).toContain('Unavailable');
    expect(entries[1].current).toBe('Fire');
    expect(() => applyDiagram(sheet, entries, new Set(['Line1']))).toThrow();
    expect(() => applyDiagram(emptySheet(), entries, new Set(['Line11']))).toThrow();
    const next = applyDiagram(sheet, entries, new Set(['Line11', 'Axis1']));
    const out = diagramExport(rows, next, 0, 'shifted');
    expect(out.content).toEqual(['[Diagram]', 'Line11=Trigger', '[Axes]', 'Axis1=Pitch']);
    expect(readDiagram(out.file!).diagrams.get(1)?.get(11)).toBe('Trigger');
    expect(previewDiagram(rows, sheet, file, 1, 0, 'guide', true).map(e => e.route?.key))
      .toEqual(['b1.0', 'b11.0', 'b128.0', 'a1']);
  });

  it('exports one Unicode sheet layer with inherited labels, without IDs, title or notes', () => {
    const axis = rows[0].routes[0];
    const next = editBinding(sheet, axis, 'Высота · 左');
    expect(layerAction(next, trigger, 1).action).toBe('Fire');
    const output = diagramExport(rows, next, 1, 'guide');
    expect(output.content).toEqual(['[Diagram]', 'Line10=Fire', '[Axes]', 'Axis1=Высота · 左']);
    expect([...output.file!.slice(0, 2)]).toEqual([255, 254]);
    for (const input of [output.file!, Uint8Array.from(Buffer.from(output.file!).swap16())]) {
      expect(readDiagram(input).axes.get(1)).toBe('Высота · 左');
    }
    const cyrillic = Uint8Array.from([...bytes('[Diagram]\nLine9='), 0xd0, 0xf3, 0xe4]);
    expect(() => readDiagram(cyrillic)).toThrow(/encoding/);
    expect(readDiagram(cyrillic, 'windows-1251').diagrams.get(1)?.get(9)).toBe('Руд');
  });

  it('identifies unavailable, changed, too long and out-of-range labels without truncating them', () => {
    const { data } = ngDemo();
    const ng = bindingRows(ngDeviceReport('NG', data, data));
    const next = editBinding(editBinding(sheet, ng[31].routes[0], 'Axis 32'), ng.at(-1)!.routes[0], '128');
    expect(diagramExport(ng, next, 0, 'shifted')).toMatchObject({ count: 0, file: undefined });
    expect(diagramExport(ng, next, 0, 'shifted').skipped).toHaveLength(3);
    expect(diagramExport(ng, next, 0, 'guide').content).toEqual(['[Diagram]', 'Line128=128']);
    const entries = previewDiagram(rows, sheet, readDiagram(bytes('[Diagram]\nLine10=Fire\nLine11=' + 'x'.repeat(97))), 1, 0, 'guide', true);
    expect(entries[0].issue).toContain('Already');
    expect(entries[1].issue).toContain('96');
    expect(() => applyDiagram(sheet, entries, new Set(['Line11']))).toThrow();
    expect(() => applyDiagram(sheet, entries, new Set(['Line99']))).toThrow();
  });

  it('rejects duplicates, invalid indices, binary data, misleading aliases and unrelated files', () => {
    for (const text of [
      '[Diagram]\nLine1=Fire\n[diagram]\nLine2=Gear', '[Diagram]\nLine1=\nLine01=Gear',
      '[Diagram]\nLine129=Wrong', '[Axes]\nAxis17=Wrong', '[Diagram]\nLine0=X',
      '[Diagram]\nAxis3=Mix', '[Diagram8]\nLine3=X', '[Diagram]\nLine9=Gear\u0000',
      '[User]\nProfile 1=Test', '[Diagram]\nLine1=   ', '[Axes]\nAxis1=\u202eText',
    ]) expect(() => readDiagram(bytes(text))).toThrow();
    expect(() => readDiagram(new Uint8Array(DIAGRAM_LIMIT + 1))).toThrow(/256 KiB/);
    expect(() => readDiagram(unicodeIniFile('[Diagram]\nLine1=' + 'a'.repeat(513)))).toThrow();
  });
});
