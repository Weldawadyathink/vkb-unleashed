import { describe, expect, it } from 'vitest';
import { combinedEvents, comparisonCsv, comparisonTrace, positionTrace, traceCsv } from './comparison';
import { Tester } from './tester';

const pad = (x = 0, held = false) => ({ axes: [x], buttons: [{ pressed: held, value: +held }] });
const game = () => new Tester('Gamepad', [], pad());

describe('simultaneous controller measurements', () => {
  it('aligns different start times and records very short taps in order', () => {
    const a = game(), b = game();
    a.gamepad(pad(), 1000);
    b.gamepad(pad(), 1200);
    a.gamepad(pad(0, true), 1300);
    b.gamepad(pad(0, true), 1302);
    b.gamepad(pad(), 1302);
    a.gamepad(pad(), 1400);
    const rows = combinedEvents([{ channel: 2, reader: b }, { channel: 1, reader: a }], 990);
    expect(rows.map(r => [r.channel, r.time, r.change])).toEqual([
      [1, 410, 'Release'], [2, 312, 'Release'], [2, 312, 'Press'], [1, 310, 'Press'],
    ]);
    expect(rows[0].duration).toBe(100);
    expect(comparisonCsv(rows)).toContain('310.000,1,Gamepad,Button 1,Press,\r\n312.000,2,Gamepad,Button 1,Press,');
    expect(rows[0].time).toBe(410);
  });

  it('bounds the combined log after merging independent histories', () => {
    const a = game(), b = game();
    for (let n = 1; n <= 600; n++) {
      a.gamepad(pad(0, !!(n % 2)), n);
      b.gamepad(pad(0, !!(n % 2)), n + 0.5);
    }
    const rows = combinedEvents([{ channel: 1, reader: a }, { channel: 2, reader: b }], 0);
    expect(rows).toHaveLength(256);
    expect(rows[0].time).toBe(600.5);
    expect(rows.at(-1)!.time).toBe(473);
    expect(a.eventCount).toBe(600);
  });

  it('aligns both raw paths and leaves gaps in device delivery', () => {
    const a = game(), b = game();
    a.gamepad(pad(-1), 1000);
    a.gamepad(pad(-0.5), 1100);
    a.gamepad(pad(0.5), 1500);
    b.gamepad(pad(0.5), 1500);
    b.gamepad(pad(1), 1600);
    expect(positionTrace(a, 0, 0, 1000)).toBe('M0,0L57,57M170,170');
    expect(positionTrace(a, 0, 0, 100)).toBe('M170,170');
    expect(positionTrace(a, 0, 1, 1000)).toBe('');
    expect(comparisonTrace(a, 0, 2000, 1000)).toBe('M0,260L90,195M450,65');
    expect(comparisonTrace(b, 0, 2000, 1000)).toBe('M450,65L540,0');
    expect(comparisonTrace(a, 0, 2000, 600)).toBe('M150,65');
    expect(comparisonTrace(a, 0, 2800, 600)).toBe('');
    expect(comparisonTrace(a, 12, 2000, 1000)).toBe('');
    expect(comparisonTrace(a, 0, 2000, 0)).toBe('');
    expect(traceCsv([{ reader: b, axis: 0, channel: 2 }, { reader: a, axis: 0, channel: 1 }], 950, 2000, 600))
      .toBe('time_ms,channel,source,axis,travel_percent\r\n550.000,1,Gamepad,1,75.0000\r\n' +
        '550.000,2,Gamepad,1,75.0000\r\n650.000,2,Gamepad,1,100.0000\r\n');
  });
});
