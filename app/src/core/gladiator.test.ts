import { expect, it, vi } from 'vitest';
import { gladiatorChart, lineOf } from './chart';
import { gripLabel, loadParts, premium, rememberParts, standard, twoEncoders } from './gladiator';
import { demoBlock } from './mock';
import { physicalEntry } from './schema';
import { wiring } from './wiring';

it('uses distinct A1 pushes, C1 directions and triggers without removing spare contact reservations', () => {
  const b = demoBlock(), saved = b.slice();
  for (let mask = 0; mask < 8; ++mask) {
    const mini = !!(mask & 1), rapid = !!(mask & 2), thumbHat = !!(mask & 4);
    const parts = { ...standard, mini, rapid, thumbHat };
    const { groups, axes } = gladiatorChart(b, parts);
    const controls = wiring(b, 0x200, undefined, { gladiator: parts });
    const keys = groups.flatMap(g => g.rows.map(r => r.key));
    const lines = keys.map(k => lineOf(controls, k));
    expect(lines).not.toContain(null);
    expect(new Set(lines).size).toBe(lines.length);
    expect(lines.includes(13)).toBe(mini);
    expect(lines.includes(34)).toBe(!mini);
    expect(lines.includes(33)).toBe(true);
    for (const line of [29, 30, 31, 32]) expect(lines.includes(line)).toBe(thumbHat);
    for (const line of [35, 36]) expect(lines.includes(line)).toBe(rapid);
    expect(axes.length).toBe(mini ? 6 : 4);
    expect(gripLabel(parts)).toBe(!mask ? 'Standard' : mask === 7 ? 'Premium' : 'Custom');
    expect([...controls.keys()]).toEqual([...wiring(b).keys()]);
  }
  expect(b).toEqual(saved);
});

it('suggests a two-encoder base only from two encoder assignments, and respects user overrides', () => {
  const b = demoBlock();
  expect(twoEncoders(b)).toBe(false);
  expect(twoEncoders(b, { ...standard, base: 'nxt' })).toBe(true);
  b.set([0x63, 2, 2, 2], physicalEntry(2));
  expect(twoEncoders(b)).toBe(true);
  expect(wiring(b).get(3)).toMatchObject({ name: 'Base encoder 3–4 · A', key: 'sw1.up' });
  expect(wiring(b, undefined, undefined, { gladiator: { ...premium, base: 'evo' } }).get(4)?.name).toBe('Sw1 down');
  expect(wiring(b, undefined, new Map([[3, 'From device']])).get(3)?.name).toBe('From device');
  b[physicalEntry(0)] = 0xff;
  expect(twoEncoders(b)).toBe(false);
});

it('leaves offline sessions and storage failures usable', () => {
  const blocked = () => { throw new Error('Storage disabled'); };
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
  try {
    expect(loadParts()).toBeUndefined();
    expect(loadParts('offline')).toBeUndefined();
    expect(rememberParts('offline', standard)).toBe(false);
  } finally { vi.unstubAllGlobals(); }
});
