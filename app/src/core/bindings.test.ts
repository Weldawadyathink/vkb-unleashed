import { describe, expect, it } from 'vitest';
import { demoBlock } from './mock';
import { freeButton, freeLine, setButton, setLayered, setRole, shiftsInUse } from './chart';
import { assignPhysical, extensionEntry, functions, owners, physicalOf, physicalSettings, referencedLines, resetLine, type Physical } from './physical';
import { assignOutput, fieldsForOutput, keyboardShortcut, outputLabels, outputName, outputOf, usageForKey, type Output } from './outputs';
import { clearLogic, logicBase, logicExtension, logicFields, logicTarget, logicType, OPERATIONS, setLogicType } from './logic';
import { getBits, logicalEntry, physicalEntry, setBits, setLogical } from './schema';
import { packed, setting } from './settings';

import { checkValues, field } from './testFields';

describe('binary settings', () => {
  it('round trips even unaligned unsigned 32-bit values without touching either side', () => {
    const b = new Uint8Array(5).fill(0x55);
    setBits(b, 0, 3, 32, 0xfedcba98);
    expect(getBits(b, 0, 3, 32)).toBe(0xfedcba98);
    expect(b[0] & 7).toBe(5);
    expect(b[4] & 0xf8).toBe(0x50);
    const saved = b.slice();
    for (const args of [[-1, 0, 1, 1], [0, -1, 1, 1], [0, 0, 33, 1], [4, 0, 9, 1], [0, 0, 1, NaN], [0, 2, 2, 4], [0, 2, 8, 0.5]])
      expect(() => setBits(b, args[0], args[1], args[2], args[3])).toThrow();
    expect(() => packed('a', 5, 1, 2).write(b, 3)).toThrow();
    expect(() => packed('a', 4, 7, 2).write(b, 3)).toThrow();
    expect(b).toEqual(saved);
  });

  it('keeps the sign, step and neighboring bits of a signed decimal setting', () => {
    const b = new Uint8Array([0xf0, 0x0f]);
    const f = setting('Offset', 0, 4, 8, { signed: true, scale: 0.1 });
    expect(f.read(b)).toBe(-0.1);
    for (const n of [-12.8, -5, 0, 0.4, 12.7]) { f.write(b, n); expect(f.read(b)).toBe(n); }
    for (const n of [12.8, -12.9, 1.55]) expect(() => f.write(b, n)).toThrow();
    expect(b[0] & 15 | b[1] & 240).toBe(0);
  });
});

describe('physical and logical assignments', () => {
  it('selects and edits each physical type without changing logical output bytes', () => {
    for (const type of Object.keys(functions) as Physical[]) {
      const b = type === 'inline' ? demoBlock().slice(0, 1024) : demoBlock();
      if (type === 'cyclic' || type === 'miniHat') b.set([1, 0x21], 8);
      const saved = b.slice();
      assignPhysical(b, 100, type, true);
      expect(physicalOf(b, 100)).toBe(type);
      checkValues(b, physicalSettings(b, 100));
      expect(b.subarray(0x20c, 0x30c)).toEqual(saved.subarray(0x20c, 0x30c));
    }
  });
  it('encodes every output and its supported values, preserving unknown assignments on other lines', () => {
    for (const type of Object.keys(outputLabels) as Output[]) {
      const b = demoBlock(), pos = logicalEntry(127);
      b.set([0xff, 0x28], pos - 2);
      assignOutput(b, 127, type);
      expect(outputOf(b, 127)).toBe(type);
      expect(outputOf(b, 126)).toBe('unknown');
      expect(b[pos - 1]).toBe(0x28);
      checkValues(b, fieldsForOutput(b, 127));
    }
  });

  it('uses Auto for 128 and refuses wraparound', () => {
    const b = demoBlock();
    expect(() => setLogical(b, 127, 'button', 128)).toThrow(/Auto/);
    expect(() => assignOutput(b, 128, 'button')).toThrow();
    expect(() => assignPhysical(b, -1, 'button')).toThrow();
    expect(outputName(b, 127)).toBe('Auto · 128');
    expect(() => setLayered(b, 10, 1, 128)).toThrow();
  });

  it('preserves a second output when renumbering in the diagram and reserves its number', () => {
    const b = demoBlock(), at = logicalEntry(9);
    b[at + 1] = 30;
    expect(freeButton(b, 95, l => l < 38)).toBe(32);
    setButton(b, demoBlock(), 10, 0, 102);
    expect([...b.subarray(at, at + 2)]).toEqual([0xe5, 30]);
    expect(outputName(b, 9)).toBe('Button 102 + 31');
  });

  it('reserves all enabled ButtonX outputs even with automatic numbers or shared Shift destinations', () => {
    const orig = demoBlock(), b = orig.slice(), wired = () => false;
    b.set([0x43, 122], physicalEntry(8));
    expect(freeLine(b, wired)).toBe(122);
    setLayered(b, 10, 1, 127);
    setLogical(b, 126, 'button', 43);
    setLayered(b, 10, 1, null, wired, orig);
    expect(outputName(b, 126)).toBe('Button 43');
    b[physicalEntry(8)] = 0x41;
    expect(referencedLines(b).has(126)).toBe(false);
    expect(referencedLines(b).has(125)).toBe(true);
    b[physicalEntry(8)] = 0x40;
    expect(referencedLines(b).has(124)).toBe(false);
    expect(referencedLines(b).has(123)).toBe(true);
  });

  it('reserves the correct ButtonM bank even with neutral, shift and duplicate modal switches', () => {
    const b = demoBlock();
    b.set([0x74, 0x80 | 119], physicalEntry(8));
    const configure = (rule: number, id: number, count: number, shift: number) => {
      setLogicType(b, rule, 16);
      const { fields, output } = logicFields(b, rule);
      field(output, 'Modal switch number').write(b, id);
      field(fields, 'Positions').write(b, count);
      field(fields, 'Shift layer').write(b, shift);
      field(fields, 'Neutral position').write(b, 1);
    };
    configure(29, 4, 4, 1);
    configure(28, 4, 2, 0);
    const original = b.slice();
    expect(freeLine(b, () => false)).toBe(119);
    expect(b).toEqual(original);
    setLogicType(b, 29, 0);
    expect(referencedLines(b).has(122)).toBe(false);
    expect(referencedLines(b).has(121)).toBe(true);
    configure(29, 1, 8, 1);
    expect(referencedLines(b).has(122)).toBe(false);
    expect(referencedLines(b.slice(0, 1024)).has(120)).toBe(true);
    expect(referencedLines(b.slice(0, 1024)).has(121)).toBe(false);
  });

  it('does not reclaim a shared shift or Boolean target', () => {
    const orig = demoBlock(), b = orig.slice(), wired = () => false;
    setLayered(b, 9, 1, 126); setLayered(b, 10, 2, 126);
    setLogical(b, 125, 'button', 34);
    setLayered(b, 9, 1, null, wired, orig);
    expect(outputName(b, 125)).toBe('Button 34');
    setLogicType(b, 0, 2);
    b[logicBase(0) + 3] = 126;
    expect(freeLine(b, wired)).toBe(125);
    b[logicBase(0) + 3] = 125;
    setLayered(b, 10, 2, null, wired, orig);
    expect(outputName(b, 125)).toBe('Button 34');
    expect(referencedLines(b).has(126)).toBe(true);
  });

  it('protects the second half of an encoder even when its bytes look like a shift', () => {
    const b = demoBlock(), saved = b.slice();
    expect(() => assignPhysical(b, 126, 'encoder')).toThrow(/both/);
    expect(() => assignPhysical(b, 127, 'encoder', true)).toThrow(/odd/);
    assignPhysical(b, 126, 'encoder', true);
    expect(owners(b)[127]).toBe(126);
    expect(() => assignPhysical(b, 127, 'none')).toThrow(/preceding/);
    b[physicalEntry(127)] = 0x49;
    expect(shiftsInUse(b).shift1).toBe(false);
    expect(() => setRole(b, saved, 128, 'button')).toThrow();
    expect([...b.slice(0x20c, 0x30c)]).toEqual([...saved.slice(0x20c, 0x30c)]);
    resetLine(b, saved, 127);
    expect(b).toEqual(saved);
    b[physicalEntry(127)] = 0x61;
    expect(physicalSettings(b, 127)).toHaveLength(0);
  });

  it('uses offset-encoded keyboard modifiers and firmware-gated extended keys', () => {
    const b = demoBlock(), at = logicalEntry(61);
    expect(usageForKey('KeyA')).toBe(4);
    expect(usageForKey('F24')).toBe(115);
    expect(usageForKey('F25')).toBeNull();
    keyboardShortcut(b, 61, 4, 0x21);
    expect([...b.subarray(at, at + 2)]).toEqual([3, 0x20]);
    expect(outputName(b, 61)).toBe('Left Ctrl + Right Shift + A');
    expect(() => keyboardShortcut(b, 61, 115, 1)).toThrow(/extended/);
    b[0x10] |= 128;
    keyboardShortcut(b, 61, 115, 0);
    expect(outputName(b, 61)).toBe('F24');
    expect(b[at + 1]).toBe(255);
  });

  it('packs a hat, repeated macro and wheel without mixing their flags', () => {
    const b = demoBlock(), at = logicalEntry(74);
    const change = (name: string, n: number) => field(fieldsForOutput(b, 74), name).write(b, n);
    assignOutput(b, 74, 'hat'); change('Hat number', 3); change('Direction', 6);
    expect([...b.slice(at, at + 2)]).toEqual([0x74, 0x85]);
    assignOutput(b, 74, 'macro'); change('Macro number', 53); change('Repeat while held', 1);
    expect([...b.slice(at, at + 2)]).toEqual([0x76, 0xb4]);
    assignOutput(b, 74, 'mouse'); change('Mouse action', 1); change('Wheel speed', 3); change('Repeat delay (ms)', 200);
    expect([...b.slice(at, at + 2)]).toEqual([0x77, 0xd1]);
    checkValues(b, fieldsForOutput(b, 74));
  });

  it('preserves other bits while swapping two pairs of axes across banks', () => {
    const b = demoBlock(), at = extensionEntry(33);
    assignPhysical(b, 33, 'aux');
    const change = (name: string, n: number) => field(physicalSettings(b, 33), name).write(b, n);
    change('Axis count', 2); change('Source axis', 9); change('Target axis', 16);
    change('Independent second pair', 1); change('Source axis 2', 6); change('Target axis 2', 11);
    expect([...b.slice(at, at + 2)]).toEqual([0xd0, 0x5a]);
    expect(b[physicalEntry(33) + 1]).toBe(0x47);
  });
});

describe('Boolean functions', () => {
  it('round trips the full function number and all independent inputs and routes', () => {
    const b = demoBlock();
    for (let op = 1; op < OPERATIONS.length; op++) {
      setLogicType(b, 29, op);
      const groups = logicFields(b, 29);
      checkValues(b, [...groups.fields, ...groups.output, ...groups.pulse]);
      expect(logicType(b, 29)).toBe(op);
    }
    expect(logicTarget(b, 29)).toBe('No output');
    const route = (name: string, n: number) => field(logicFields(b, 29).output, name).write(b, n);
    route('Output layer', 1); expect(logicTarget(b, 29)).toBe('Virtual 1');
    route('Output number', 128); expect(logicTarget(b, 29)).toBe('Virtual 128');
    route('Output layer', 3); route('Output number', 7); expect(logicTarget(b, 29)).toBe('SubShift 7');
    route('Output layer', 2); route('Output number', 2); expect(logicTarget(b, 29)).toBe('Shift 2');
  });
  it('handles the split timing bit and preserves unrelated flags and previous revisions', () => {
    const b = demoBlock(), at = logicExtension(29);
    b.set([5, 0x20, 0x32, 0xf5], at);
    const saved = b.slice();
    setLogicType(b, 29, 3);
    const time = field(logicFields(b, 29).pulse, 'Pulse time (ms)');
    for (const n of [1, 127, 128, 255]) {
      time.write(b, n);
      expect(time.read(b)).toBe(n);
      expect(b[at] & 7).toBe(5);
      expect(b[at + 1] & 0x60).toBe(0x20);
    }
    clearLogic(b, 29, saved);
    expect(b).toEqual(saved);
    b[9] = 0x20;
    clearLogic(b, 29);
    expect(b[at]).toBe(5);
    expect(logicFields(b, 29).pulse).toHaveLength(0);
  });
});
