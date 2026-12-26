import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { bindingCsv, bindingFile, bindingRows, editBinding, emptySheet, filterRows, layerAction, needsReview,
  readBindingFile, SHEET_LIMIT, type Sheet } from './bindings';
import { appendEdit, redo, undo, type Timeline } from './draft';
import { demoBlock } from './mock';
import { deviceReport } from './report';
import { logicalEntry } from './schema';
import { removeSheet, saveSheet, sheets } from './sheetLibrary';
import { ngDemo } from './v20Demo';
import { ngDeviceReport } from './v20Report';
import { ngUnitCount, ngUnitFields } from './v20Units';
import { wiring } from './wiring';

const b = demoBlock();
const report = deviceReport('Demo', b, b, wiring(b, 0x200));
const rows = bindingRows(report);
const base = { ...emptySheet(), title: 'Mission Ω', notes: 'Night\nCheck fuel' };
const trigger = rows.find(row => row.kind === 'Line' && row.number === 10)!;
const first = editBinding(base, trigger.routes[0], 'Fire');
const file = (s: Sheet) => new TextEncoder().encode(JSON.stringify({ format: 'vkb-unleashed-bindings', version: 1, ...s }));

describe('game bindings', () => {
  it('keeps all three layers independent and marks relabelled or remapped controls for review', () => {
    expect(trigger).toMatchObject({ kind: 'Line', number: 10, control: 'Trigger 1' });
    const second = editBinding(first, trigger.routes[1], 'Laser');
    const sheet = editBinding(second, trigger.routes[2], 'Survival');
    expect([0, 1, 2].map(n => layerAction(sheet, trigger, n).action)).toEqual(['Fire', 'Laser', 'Survival']);
    expect(filterRows(rows, sheet, 'review', '')).toEqual([]);
    expect(filterRows(rows, sheet, 'actions', ' lasER ')).toEqual([trigger]);
    const changed = b.slice();
    changed[logicalEntry(9)] = 0x80 | 65;
    const next = bindingRows(deviceReport('Editor', changed, b, wiring(b, 0x200)));
    const after = next.find(row => row.kind === 'Line' && row.number === 10)!;
    expect(filterRows(next, sheet, 'review', '')).toEqual([after]);
    const key = after.routes[0];
    const typed = editBinding(sheet, key, 'New');
    expect(needsReview(typed, key)).toBe(true);
    const updated = editBinding(typed, key, 'New', true);
    expect(needsReview(updated, key)).toBe(false);
    expect(needsReview(updated, { ...key, control: 'A different control' })).toBe(true);
    expect(first.actions['b10.0'].action).toBe('Fire');
    expect(editBinding(first, trigger.routes[0], '')).toEqual(base);
  });
  it('shows missing axes for review on smaller profiles without silently dropping them', () => {
    const sheet = editBinding(first, rows[15].routes[0], 'Pitch');
    const smaller = bindingRows({ ...report, axes: report.axes.slice(0, 8) });
    expect(filterRows(smaller, sheet, 'review', 'pitch')).toEqual([smaller[15]]);
    expect(filterRows(smaller, sheet, 'all', '')).toHaveLength(137);
    expect(filterRows(smaller, base, 'all', '')).toHaveLength(136);
    expect(() => editBinding(sheet, smaller[15].routes[0], 'Pitch', true)).toThrow(/axis/);
    expect(editBinding(sheet, smaller[15].routes[0], '')).toEqual(first);
  });
  it('carries V20 notes across generations and uses version 2 only when needed', async () => {
    const { name, data } = ngDemo();
    const all = bindingRows(ngDeviceReport(name, data, data));
    const axis = all[31].routes[0];
    const shifted = all.find(row => row.kind === 'Line' && row.number === 4)!.routes[1];
    expect(shifted.output).toContain('Line 26');
    const common = editBinding(base, shifted, 'Boost');
    const sheet = editBinding(common, axis, 'Pitch');
    const version = (s: Sheet) => JSON.parse(new TextDecoder().decode(bindingFile(s))).version;
    expect(version(common)).toBe(1);
    expect(version(sheet)).toBe(2);
    expect(version(editBinding(sheet, axis, ''))).toBe(1);
    expect(() => readBindingFile(file(sheet))).toThrow(/axis/);
    for (const key of ['a0', 'a33', 'a17\n', 'a32.0', 'a017']) {
      const invalid = { ...sheet, actions: { ...sheet.actions, [key]: sheet.actions.a32 } };
      expect(() => bindingFile(invalid)).toThrow(/axis/);
    }
    const saved = await saveSheet(sheet, 'V20');
    expect(saved.sheet).toEqual(sheet);
    expect(filterRows(rows, saved.sheet, 'review', 'pitch')).toEqual([rows[31]]);
    expect(filterRows(rows, saved.sheet, 'review', '')).toHaveLength(2);
    expect(filterRows(all, saved.sheet, 'review', '')).toEqual([]);
    await removeSheet(saved);
  });
  it('can save notes even for overlapping V20 units', () => {
    const { name, data } = ngDemo();
    for (let i = 0; i < ngUnitCount; i++) {
      const f = ngUnitFields(i);
      f.type.write(data, 1);
      f.axis.write(data, 1); f.axes.write(data, 7);
      f.button.write(data, 1); f.buttons.write(data, 15);
    }
    const all = bindingRows(ngDeviceReport(name, data, data));
    const contact = all.find(row => row.kind === 'Line' && row.number === 15)!.routes[0];
    expect(contact.control).toContain('U24.15');
    const sheet = editBinding(editBinding(base, all[0].routes[0], 'Throttle'), contact, 'Rockets');
    expect(readBindingFile(bindingFile(sheet))).toEqual(sheet);
  });
  it('uses the normal note on a diagram only when the shifted output is the same', () => {
    const normal = trigger.routes[0];
    expect(layerAction(first, { ...trigger, routes: [normal, { ...normal, key: 'b10.1' }] }, 1).action).toBe('Fire');
    expect(layerAction(first, { ...trigger, routes: [normal, { ...normal, key: 'b10.1', output: 'None' }] }, 1).action).toBe('');
  });
  it('safely transfers all controls and excludes the previous library and controller identities', () => {
    const sheet = { ...base, actions: Object.fromEntries(rows.flatMap(row => row.routes.map(route => [
      route.key, { output: '出'.repeat(256), control: '字'.repeat(256), action: '火'.repeat(96) },
    ]))) };
    const encoded = bindingFile({ ...sheet, unit: 'secret', id: 32 } as Sheet);
    expect(encoded.byteLength).toBeLessThanOrEqual(SHEET_LIMIT);
    expect(Object.keys(sheet.actions)).toHaveLength(416);
    expect(readBindingFile(encoded)).toEqual(sheet);
    expect(new TextDecoder().decode(encoded)).not.toContain('secret');
    const csv = bindingCsv(editBinding(first, trigger.routes[0], ' =formula,"quoted"'), [rows[0], trigger], true);
    expect(csv.split('\r\n')).toHaveLength(6);
    expect(csv).toContain('"\u0027=formula,""quoted"""');
  });
  it('rejects invalid keys, layers, oversized files, control characters and wrong types', () => {
    const entry = first.actions['b10.0'];
    for (const key of ['b10', 'a17', 'a1.1', 'b00.1', 'b1.3', 'A1', 'b129.1', 'b10.0\n', '__proto__']) {
      expect(() => readBindingFile(file({ ...base, actions: { [key]: entry } }))).toThrow();
    }
    for (const data of [{ title: '' }, { notes: 0 }, { actions: null }, { actions: [] }, { actions: { a2: null } },
      { title: '\u202eHidden' }, { actions: { a1: { ...entry, action: 'a'.repeat(97) } } }])
      expect(() => readBindingFile(file({ ...base, ...data } as Sheet))).toThrow();
    for (const bytes of [new Uint8Array([255]), new Uint8Array(SHEET_LIMIT + 1), new TextEncoder().encode('{}')])
      expect(() => readBindingFile(bytes)).toThrow();
  });
  it('round trips actions through undo and redo separately from the controller', () => {
    const h: Timeline<Sheet> = { past: [], present: base, future: [] };
    const next = appendEdit(appendEdit(h, first), editBinding(first, trigger.routes[0], 'Fire group'), true);
    expect(undo(next).present).toBe(base);
    expect(redo(undo(next)).present).toBe(next.present);
    expect(b).toEqual(demoBlock());
  });
  it('refuses stale edits and deletion and keeps independent library copies', async () => {
    const saved = await saveSheet(first, 'A');
    const another = await saveSheet({ ...first, title: 'Second' }, 'B');
    const updated = await saveSheet({ ...first, title: 'Renamed' }, 'A', saved);
    await expect(saveSheet(first, 'A', saved)).rejects.toThrow(/another window/);
    await expect(removeSheet(saved)).rejects.toThrow(/another window/);
    expect(await sheets()).toContainEqual(updated);
    await removeSheet(updated);
    await expect(saveSheet(first, 'A', updated)).rejects.toThrow(/another window/);
    expect(await sheets()).toEqual([another]);
    await removeSheet(another);
  });
});
