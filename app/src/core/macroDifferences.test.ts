import { describe, expect, it } from 'vitest';
import { macroDifferences } from './macroDifferences';
import { assignStep, bankForWrite, emptyBank, enableBank, setOptions, stepAt, timeAt } from './macros';

describe('macro bank write review', () => {
  it('shows changed commands separately from previously stored steps that will become live', () => {
    const before = emptyBank();
    before.set([0x78, 1, 0x7c, 0], stepAt(0, 0));
    setOptions(before, 0, 2, true);
    const draft = before.slice();
    enableBank(draft, true);
    setOptions(draft, 1, 6, true);
    draft[timeAt(2)] = 0x85;
    draft.set([0x74, 0x49, 0x77, 0xe6, 0x77, 0x15, 0x76, 0x94], stepAt(1, 0));
    const { rows, activating } = macroDifferences(before, draft);
    expect(rows).toEqual([
      { area: 'Macro bank', label: 'Enabled', from: 'Off', to: 'On' },
      { area: 'Timing set 3', label: 'Press', from: '100 ms', to: '50 ms' },
      { area: 'Macro 2', label: 'Timing set', from: '1', to: '7' },
      { area: 'Macro 2', label: 'Continue to next row', from: 'Off', to: 'On' },
      ...['Hat 2 · Right · Controller 2', 'Wheel up · Speed 8 · 300 ms', 'Screen point 3', 'Macro 21 · repeat']
        .map((to, i) => ({ area: 'Macro 2', label: 'Step ' + (i + 1), from: 'Empty', to })),
    ]);
    expect(activating.map(r => r.to)).toEqual(['Sleep', 'Delay · 150 ms · Timing set', 'On']);
    expect(macroDifferences(draft, before).activating).toEqual([]);
  });
  it('describes identical labels with their distinct bytes and handles a full bank', () => {
    const before = emptyBank(), after = emptyBank();
    before[timeAt(7)] = 1;
    before.set([0x7c, 0], 0); after.set([0x7c, 128], 0);
    const { rows } = macroDifferences(before, after);
    expect(rows).toHaveLength(2);
    expect(rows[0].from).toContain('100 ms · 0x01');
    expect(rows[1].to).not.toBe(rows[1].from);
    before.fill(255, 0, 944);
    after.fill(128, 0, 944);
    expect(macroDifferences(before, after).rows).toHaveLength(473);
  });
  it('retains reserved controller bytes, with no effect on the original or imported file', () => {
    const before = emptyBank(), draft = emptyBank();
    const reserved = [1019, 1021, 1022, 1023];
    for (const i of reserved) draft[i] = i & 127;
    const result = macroDifferences(before, draft);
    expect(result.preserved).toEqual(reserved);
    expect(result.rows).toEqual([]);
    expect(result.after).toEqual(before);
    assignStep(draft, 117, 3, 'button');
    setOptions(draft, 117, 7, false);
    enableBank(draft, true);
    const { payload } = bankForWrite(before, draft);
    for (const i of reserved) { expect(payload[i]).toBe(255); expect(draft[i]).toBe(i & 127); }
    expect(payload[1018]).toBe(0x8f);
    expect(payload[1020]).toBe(0xa5);
    expect(before).toEqual(emptyBank());
  });
});
