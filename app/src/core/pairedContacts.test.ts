import { expect, it } from 'vitest';
import { blockCrcOk, withFixedCrc } from './block';
import { standard, type GladiatorParts } from './gladiator';
import { demoBlock } from './mock';
import { contactPairs, copyRestriction, differsOn, matchButtons, unavailable, type GripDraft } from './pairedContacts';
import { logicalEntry, physicalAxisBase, physicalEntry, setLogicalButton } from './schema';
import { wiring } from './wiring';

function grip(left: boolean, change?: (b: Uint8Array) => void, parts?: GladiatorParts): GripDraft {
  const productId = left ? 0x201 : 0x200;
  const b = demoBlock();
  if (left) b[0x332] ^= 1;
  change?.(b);
  const block = withFixedCrc(b);
  return { block, original: block, controls: wiring(block, productId, undefined, { gladiator: parts }), productId, parts };
}
const trigger = 'trigger:trigger.1', rapid = 'rapid:rapid.fire.down';
const pair = () => ({ left: grip(true, b => setLogicalButton(b, 9, 62)), right: grip(false) });

it('matches a moved SCG by key, ignores aliases and edits just the selected target outputs and checksum', () => {
  const left = grip(true, b => {
    b[0x334] = 0x43; // register 3
    b.set([0xff, 0x7f], physicalEntry(17));
    b.set([0xff, 0x7f], physicalEntry(43));
    setLogicalButton(b, 17, 62);
    setLogicalButton(b, 43, 61);
    b[physicalAxisBase(0) + 4] = 44;
  });
  left.controls.get(18)!.name = 'Custom';
  const right = grip(false), before = right.block.slice(), other = left.block.slice();
  const p = { left, right };
  const row = contactPairs(p).find(r => r.id === trigger)!;
  expect(row.left?.line).toBe(18);
  expect(row.right?.line).toBe(10);
  expect(differsOn(row, 0)).toBe(true);
  const { changes, updated, duplicates } = matchButtons(p, 'right', new Set([trigger, rapid]));
  expect(changes.map(c => c.line).sort((a, b) => a - b)).toEqual([10, 36]);
  expect(left.block).toEqual(other);
  expect(right.block).toEqual(before);
  setLogicalButton(before, 9, 62);
  setLogicalButton(before, 35, 61);
  expect(updated).toEqual(withFixedCrc(before));
  expect(blockCrcOk(updated)).toBe(true);
  expect(duplicates).toEqual([]);
});

it('separates an NXT encoder and an EVO switch, different inserts, missing triggers and ambiguous names', () => {
  const left = grip(true, undefined, { ...standard, base: 'nxt' });
  const right = grip(false);
  const rows = contactPairs({ left, right });
  expect(rows.filter(r => r.group === 'encoder2').every(r => r.left && !r.right)).toBe(true);
  expect(rows.filter(r => r.group === 'sw1').every(r => r.right && !r.left)).toBe(true);
  expect(rows.filter(r => ['c1', 'thumb', 'a1', 'mini', 'rapid'].includes(r.group)).every(r => !r.right || !r.left)).toBe(true);
  const duplicate = { ...left, controls: new Map(left.controls).set(120, { ...left.controls.get(10)! }) };
  expect(() => matchButtons({ left: duplicate, right }, 'right', new Set([trigger]))).toThrow(/matching contact/);
});

it('distinguishes shifted outputs, protects references, and reports duplicate button numbers after all edits', () => {
  const left = grip(true, b => {
    setLogicalButton(b, 9, 2);
    setLogicalButton(b, 8, 1);
    b[physicalEntry(9)] = 0x80 | 70;
  });
  const right = grip(false);
  const p = { left, right };
  const row = contactPairs(p).find(r => r.id === trigger)!;
  expect(row.left?.outputs[1]).toContain('line 71');
  const result = matchButtons(p, 'left', new Set([trigger]));
  expect(result.duplicates).toEqual([[1, [9, 10]]]);
  expect(result.updated[physicalEntry(9)]).toBe(left.block[physicalEntry(9)]);
  expect(matchButtons(p, 'left', new Set([trigger, 'trigger:trigger.2'])).duplicates).toEqual([]);
  const routed = grip(false, b => { b[physicalEntry(10)] = 0x80 | 9; });
  expect(() => matchButtons({ left, right: routed }, 'right', new Set([trigger]))).toThrow(/uses this line/);
});

it('refuses stale, empty, out of range and non-button copies', () => {
  const p = pair();
  for (const list of [[], ['bogus'], [trigger, 'missing']])
    expect(() => matchButtons(p, 'right', new Set(list))).toThrow(/again/);
  const changed = (edit: (b: Uint8Array) => void) => ({ ...p, right: grip(false, edit) });
  expect(copyRestriction(changed(b => b[8]--), 'left')).toMatch(/firmware/);
  expect(copyRestriction(changed(b => b[11] &= ~8), 'left')).toMatch(/logical mapping/);
  for (const opposite of [changed(b => b[logicalEntry(9) + 1] = 32), changed(b => b[logicalEntry(9)] = 4),
    changed(b => b[physicalEntry(9)] = 0x49), changed(b => b[0x1d] = 32)]) {
    expect(unavailable(contactPairs(opposite).find(r => r.id === trigger)!, opposite, 'right')).toBeTruthy();
    expect(() => matchButtons(opposite, 'right', new Set([trigger]))).toThrow();
  }
  expect(() => contactPairs({ left: p.right, right: p.left })).toThrow(/grip/);
  p.left.block[22] ^= 1;
  expect(() => matchButtons(p, 'right', new Set([trigger]))).toThrow(/checksum/);
});
