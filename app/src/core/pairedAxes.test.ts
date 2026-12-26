import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { setPartner } from './axes';
import { blockCrcOk, CLASSIC_SIZE, diffBlocks, loadBlockFile, profileSizes, withFixedCrc } from './block';
import { curveMode, curvePoints, setGains } from './curve';
import { demoBlock } from './mock';
import { compareAxes } from './pairedAxes';
import type { GripDraft } from './pairedContacts';
import { curveNumberAt, logicalAxisBase, physicalAxisBase, physicalEntry } from './schema';
import { wiring } from './wiring';

type Edit = (b: Uint8Array) => void;
function grip(block: Uint8Array): GripDraft {
  return { block, original: block, controls: wiring(block) };
}
function pair(editLeft?: Edit, editRight?: Edit, size: number = demoBlock().length) {
  const left = demoBlock().slice(0, size), right = left.slice();
  left[0x332] ^= 1;
  editLeft?.(left);
  editRight?.(right);
  return { left: grip(withFixedCrc(left)), right: grip(withFixedCrc(right)) };
}
const y = logicalAxisBase(1);
const reverse: Edit = b => { b[y] ^= 64; };
const set = (...ids: string[]) => new Set(ids);

it.each(profileSizes)('copies only selected logical settings across %i-byte profiles', size => {
  const edit = (b: Uint8Array) => {
    reverse(b);
    b[y + 3] = 18;
    b[y + 4] = 12;
    if (size !== CLASSIC_SIZE) b[curveNumberAt(1) + 1] = 4;
  };
  const drafts = pair(b => {
    edit(b);
    b[physicalAxisBase(1) + 4] ^= 53;
    b[0xb] &= ~8;
    b[0x3f0] ^= 4;
  }, undefined, size);
  const { left, right } = drafts, before = right.block.slice(), other = left.block.slice();
  const plan = compareAxes(drafts, 'right');
  expect(plan.restriction).toBe('');
  expect(plan.rows.filter(r => r.differs).map(r => r.index)).toEqual([1]);
  expect(plan.changes.map(c => c.id)).toEqual(['1-inverted', '1-low', '1-high', ...(size === CLASSIC_SIZE ? [] : ['1-anti'])]);
  expect(plan.changes[1]).toMatchObject({ before: '3%', after: '1.8%' });
  const one = before.slice();
  reverse(one);
  expect(plan.apply(set('1-inverted'))).toEqual(withFixedCrc(one));
  const expected = before.slice();
  edit(expected);
  expect(plan.apply(new Set(plan.changes.map(c => c.id)))).toEqual(withFixedCrc(expected));
  expect(left.block).toEqual(other);
  expect(right.block).toEqual(before);
  const back = compareAxes(drafts, 'left');
  expect(back.rows).toEqual(plan.rows);
  expect(back.changes[0]).toMatchObject({ before: 'Inverted', after: 'Normal' });
  expect(diffBlocks(other, back.apply(set('1-inverted')))).toEqual([{ start: y, end: y }]);
});

it('requires compatible firmware and checksums, and rejects invalid combinations without editing either draft', () => {
  const drafts = pair(reverse);
  const plan = compareAxes(drafts, 'right');
  expect(() => plan.apply(set())).toThrow(/Select/);
  expect(() => plan.apply(set('1-inverted', '7-low'))).toThrow(/compatible/);
  const changed = compareAxes(pair(reverse, b => b[8]--), 'right');
  expect(changed.restriction).toMatch(/firmware/);
  expect(changed.rows.some(r => r.differs)).toBe(true);
  expect(() => changed.apply(set('1-inverted'))).toThrow(/firmware/);
  drafts.left.block[23] ^= 1;
  expect(compareAxes(drafts, 'left').restriction).toMatch(/checksum/);
});

it('shows inactive, hidden, differently routed, combined and relative outputs without copying them', () => {
  for (const change of [
    (b: Uint8Array) => b[y] ^= 16,
    (b: Uint8Array) => b[y] ^= 32,
    (b: Uint8Array) => b[y] ^= 1,
    (b: Uint8Array) => b[y + 2] ^= 16,
    (b: Uint8Array) => b[physicalAxisBase(1)] ^= 4,
    (b: Uint8Array) => setPartner(b, 1, 0),
  ]) {
    const plan = compareAxes(pair(reverse, change), 'right');
    expect(plan.rows.find(r => r.index === 1)?.differs).toBe(true);
    expect(plan.changes).toEqual([]);
  }
  for (const change of [(b: Uint8Array) => b[y + 5] |= 8, (b: Uint8Array) => b[y + 6] |= 128,
    (b: Uint8Array) => b[y] &= ~32]) {
    const plan = compareAxes(pair(b => { change(b); reverse(b); }, change), 'right');
    expect(plan.skipped.get(1)?.join()).toContain('routing');
    expect(plan.changes).toEqual([]);
  }
});

it('keeps linked deadzones intact on both hands, even with a disabled secondary', () => {
  const drafts = pair(b => { b[y + 3] = 28; b[y + 4] = 11; }, b => setPartner(b, 7, 1));
  for (const hand of ['right', 'left'] as const) {
    const plan = compareAxes(drafts, hand);
    expect(plan.changes.map(c => c.id)).toEqual(['1-high']);
    expect(plan.skipped.get(1)?.join()).toMatch(/shared/);
  }
  const tooLarge = compareAxes(pair(b => b[y + 3] = 255), 'right');
  expect(tooLarge.skipped.get(1)?.join()).toContain('range');
});

it('copies ten gains to an independent active curve and refuses ambiguous or unsafe curves on either stick', () => {
  const a: Edit = b => setGains(b, 1, curvePoints(35));
  const b: Edit = b => setGains(b, 1, curvePoints(60));
  const drafts = pair(a, b);
  const plan = compareAxes(drafts, 'right'), expected = drafts.right.block.slice();
  a(expected);
  expect(plan.changes.map(c => c.id)).toEqual(['1-gains']);
  expect(plan.apply(set('1-gains'))).toEqual(withFixedCrc(expected));
  for (const change of [
    (b: Uint8Array) => b[curveNumberAt(7)] = 2,
    (b: Uint8Array) => b[logicalAxisBase(0)] |= 1,
    (b: Uint8Array) => b.set([0x2a, 2], physicalEntry(9)),
    (b: Uint8Array) => curveMode(1).write(b, 1 - curveMode(1).read(b)),
  ]) {
    const each = pair(a, d => { b(d); change(d); });
    for (const hand of ['right', 'left'] as const) {
      const guarded = compareAxes(each, hand);
      expect(guarded.changes.map(c => c.id)).not.toContain('1-gains');
      expect(guarded.skipped.get(1)).toBeDefined();
    }
  }
  const falling = compareAxes(pair(d => setGains(d, 1, [200, 5, ...curvePoints(35).slice(2)]), b), 'right');
  expect(falling.skipped.get(1)?.join()).toContain('falling');
  expect(compareAxes(pair(a), 'left').skipped.get(1)?.join()).toContain('active curve');
});

const files = ['Left stick 18Dec RCtrl modifier and Y invert.cfg', 'Right stick 18Dec RCtrl modifier.cfg']
  .map(f => join(process.env.VKB_PROFILE_DIR ?? '', f));
it.runIf(files.every(f => existsSync(f)))('isolates the logical Y inversion on a public EVO pair while preserving calibration', () => {
  const [left, right] = files.map(f => grip(loadBlockFile(new Uint8Array(readFileSync(f)))));
  const plan = compareAxes({ left, right }, 'right');
  expect(plan.changes.map(x => x.id)).toEqual(['1-inverted']);
  expect(plan.rows.filter(r => r.differs).map(r => r.index)).toEqual([1]);
  const result = plan.apply(set('1-inverted'));
  expect(diffBlocks(right.block, result)).toEqual([{ start: y, end: y }]);
  expect(blockCrcOk(result)).toBe(true);
  expect(result[y]).toBe(left.block[y]);
});
