import { describe, expect, it } from 'vitest';
import { bindingFile, bindingRows, editBinding, emptySheet, readBindingFile } from './bindings';
import { addDcsActions, dcsTargets, matchDcsActions, suggestedDcs, type DcsChoice, type DcsMatch } from './dcsBindings';
import { DCS_LIMIT, readDcsDiff, type DcsAction } from './dcsDiff';
import { demoBlock } from './mock';
import { deviceReport } from './report';
import { logicalAxisBase, logicalEntry } from './schema';
import { ngAxis, ngContact, ngOutput } from './v20';
import { setNgFunction } from './v20Buttons';
import { ngDemo } from './v20Demo';
import { ngDeviceReport } from './v20Report';
import { wiring } from './wiring';

const parse = (s: string) => readDcsDiff(new TextEncoder().encode(s));
const head = 'local diff = { ["keyDiffs"] = { ["a"] = { ["name"] = "Gear", ["added"] = { [1] = { ["key"] = "JOY_BTN1",';
const end = '} } } } } return diff';

describe('read DCS joystick differences as data', () => {
  it('accepts saved syntax, decimal filters, notes in several languages and game modifiers', () => {
    const actions = parse(String.raw`﻿-- File saved locally
      local diff = {
        ["axisDiffs"] = {
          ["a2002cdnil"] = { ["changed"] = { [1] = {
            ["filter"] = { ["curvature"] = { [1] = -1.2e-05, [2] = 0.32 }, ["invert"] = true, ["slider"] = false },
            ["key"] = "JOY_X" } }, ["name"] = "Roll" },
        },
        ["keyDiffs"] = {
          ["d42"] = {
            ["added"] = { [1] = { ["key"] = "JOY_BTN1", ["reformers"] = { [1] = "LAlt", [2] = "Shift" } } },
            ["removed"] = { [4] = { ["key"] = "JOY_BTN2", }, },
            ["name"] = "Пуск \"左\" -- Ω",
          },
        },
      }; return diff; -- end`);
    expect(actions.map(a => [a.key, a.change, a.filter])).toEqual([
      ['JOY_X', 'changed', true], ['JOY_BTN1', 'added', false], ['JOY_BTN2', 'removed', false],
    ]);
    expect(actions[1]).toMatchObject({ name: 'Пуск "左" -- Ω', modifiers: ['LAlt', 'Shift'] });
    expect(parse((head + end).replace('local diff =', 'return').replace('return diff', ''))).toHaveLength(1);
  });
  it('refuses expressions, calls, extra statements, duplicate keys and invalid text', () => {
    for (const s of [
      head + end + ' os.execute("x")', head + end.replace('return diff', 'return diff()'),
      'localother = {}', 'os.exit()', 'return {}', 'local diff = {} return another', head + end.slice(0, -4),
      head + '["key"]="JOY_BTN2"' + end, head + '["a"] = require("b")' + end, head + '["x"] = 1+2' + end,
      head + '["x"] = [=[function]=]' + end, head + '["x"] = 9e9999' + end, head + '["x"] = "\\z"' + end,
      head + '["reformers"] = {["a"]="b"}' + end, head + '["reformers"] = { [1] = {} }' + end,
      head.replace('Gear', 'X\u202e') + end, head.replace('[1]', '[1.5]') + end, head.replace('Gear', 'x'.repeat(513)) + end,
    ]) expect(() => parse(s), s.slice(-40)).toThrow();
    expect(() => readDcsDiff(Uint8Array.of(0xff, 0x80))).toThrow(/UTF-8/);
  });
  it('limits parser memory, recursion and fan-out', () => {
    expect(() => parse(' '.repeat(DCS_LIMIT + 1))).toThrow(/1 MiB/);
    expect(() => parse(head + '["x"] = {'.repeat(20) + '}'.repeat(20) + end)).toThrow(/nested/);
    expect(() => parse('return {' + Array.from({ length: 32769 }, (_, i) => '[' + (i + 1) + ']=0,').join('') + '}')).toThrow(/entries/);
    const entries = Array.from({ length: 4097 }, (_, i) => '[' + (i + 1) + ']={["key"]="JOY_BTN1"},').join('');
    expect(() => parse(head.split('[1]')[0] + entries + end.slice(1))).toThrow(/Too many DCS/);
  });
});

function index(b = demoBlock()) {
  return dcsTargets(b, bindingRows(deviceReport('Test', b, b, wiring(b, 0x200))));
}
const ngIndex = (b = ngDemo().data) => dcsTargets(b, bindingRows(ngDeviceReport('Test', b, b)));
const action = (key: string, name = 'Pitch', props?: Partial<DcsAction>): DcsAction =>
  ({ id: 'd1', name, key, axis: !key.startsWith('JOY_BTN'), change: 'added', modifiers: [], filter: false, ...props });
const routes = (data: ReturnType<typeof index>, key: string) => (data.byKey.get(key) ?? []).map(t => t.route.key);

describe('place DCS actions on controller outputs', () => {
  it('uses remapped buttons, HID axes and hat directions, ignoring unchanged Shift columns', () => {
    const data = index();
    expect(routes(data, 'JOY_BTN1')).toEqual(['b10.0']);
    expect(routes(data, 'JOY_BTN_POV1_U')).toEqual(['b18.0']);
    expect(routes(data, 'JOY_RZ')).toEqual(['a3']);
    expect(routes(data, 'JOY_Z')).toEqual(['a4']);
    const matches = matchDcsActions(data, emptySheet(), [action('JOY_BTN1', 'Fire'), action('JOY_RZ', 'Rudder'), action('JOY_X', 'Roll', { change: 'changed' })]);
    const sheet = addDcsActions({ ...emptySheet(), title: 'Night' }, suggestedDcs(matches));
    expect(Object.keys(sheet.actions)).toEqual(['b10.0', 'a3', 'a1']);
    expect(readBindingFile(bindingFile(sheet))).toEqual(sheet);
  });
  it('leaves duplicates, hidden axes, missing or removed controls and alternate devices for review', () => {
    const b = demoBlock();
    b[logicalAxisBase(1)] &= ~32;
    b[logicalAxisBase(2) + 1] = 0;
    b[logicalAxisBase(3) + 1] = 6;
    b[0x1d] = 12;
    b[0x1e] = 0;
    b[logicalEntry(8)] = 128;
    const data = index(b);
    expect(routes(data, 'JOY_X')).toEqual(['a1', 'a3']);
    expect(routes(data, 'JOY_Y')).toEqual([]);
    expect(routes(data, 'JOY_BTN_POV1_D')).toEqual([]);
    expect(routes(data, 'JOY_BTN1')).toEqual(['b9.0', 'b10.0']);
    expect(routes(data, 'JOY_BTN29')).toEqual([]);
    expect(routes(data, 'JOY_SLIDER1')).toEqual(['a4']);
    const matches = matchDcsActions(data, emptySheet(), ['JOY_X', 'JOY_Y', 'JOY_BTN1', 'JOY_SLIDER2', 'JOY_BTN29'].map(k => action(k)));
    expect(suggestedDcs(matches).size).toBe(0);
    b[0x1e] |= 8;
    expect(suggestedDcs(matchDcsActions(index(b), emptySheet(), [action('JOY_RX')])).size).toBe(0);
  });
  it('traces V20 direct and shifted buttons, stops at virtual functions and skips disabled axes', () => {
    const b = ngDemo().data;
    expect(routes(ngIndex(b), 'JOY_BTN26')).toEqual(['b4.1', 'b26.0']);
    b[ngAxis(0)] &= ~32;
    b.set([128 | 12, 13], ngOutput(0));
    b[ngContact(3) + 1] = 254;
    setNgFunction(b, 'layer', 1, 'tempo');
    const data = ngIndex(b);
    expect(routes(data, 'JOY_X')).toEqual([]);
    expect(routes(data, 'JOY_Y')).toEqual(['a2']);
    expect(routes(data, 'JOY_BTN2')).toEqual([]);
    expect(routes(data, 'JOY_BTN26')).toEqual(['b26.0']);
    expect(routes(data, 'JOY_BTN13')).toContain('b1.0');
    expect(routes(data, 'JOY_BTN14')).toContain('b1.0');
  });
  it('never assumes game modifiers are controller shifts, replaces no notes automatically and rejects two choices per control', () => {
    const data = index();
    const trigger = data.byKey.get('JOY_BTN1')![0];
    const sheet = editBinding(emptySheet(), trigger.route, 'Old');
    const [existing, normal, modified, removed] = matchDcsActions(data, sheet, [
      action('JOY_BTN1', 'Fire'), action('JOY_BTN2', 'Release'),
      action('JOY_BTN2', 'Aux', { modifiers: ['LShift'] }), action('JOY_BTN1', 'Gone', { change: 'removed' }),
    ]);
    expect(modified.text).toBe('LShift + Aux');
    expect(suggestedDcs([existing, normal, modified, removed]).size).toBe(0);
    const choices = new Map<DcsMatch, DcsChoice>([[existing, { target: trigger, text: 'New' }]]);
    expect(() => addDcsActions(sheet, choices)).toThrow(/Confirm/);
    choices.set(existing, { target: trigger, text: 'New', replace: true });
    expect(addDcsActions(sheet, choices).actions['b10.0'].action).toBe('New');
    expect(sheet.actions['b10.0'].action).toBe('Old');
    choices.set(normal, { target: trigger, text: 'Second' });
    expect(() => addDcsActions(sheet, choices)).toThrow(/only one/);
    choices.clear(); choices.set(removed, { target: trigger, text: 'Gone' });
    expect(() => addDcsActions(sheet, choices)).toThrow();
  });
});
