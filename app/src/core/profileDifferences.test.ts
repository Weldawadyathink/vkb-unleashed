import { describe, expect, it } from 'vitest';
import { profileSizes } from './block';
import { makeActive, setType } from './detents';
import { eventAt, gaugeAt, setRgb } from './lighting';
import { setLogicType } from './logic';
import { demoBlock } from './mock';
import { assignPhysical, extensionEntry, physicalSettings } from './physical';
import { profileDifferences } from './profileDifferences';
import { deviceReport } from './report';
import { changedAssignments } from './review';
import { logicalEntry, physicalEntry } from './schema';
import { field } from './testFields';

describe('named settings in profile comparisons', () => {
  it('uses independent schemas when a low deadzone byte becomes a partner index', () => {
    const b = demoBlock(), after = b.slice();
    after[0x3d] |= 64;
    after[0x3f] = 1;
    const diff = profileDifferences(b, after);
    expect(diff).toContainEqual({ area: 'Axis 1', label: 'Deadzone, centre / low (%)', from: '3', to: '—' });
    expect(diff).toContainEqual({ area: 'Axis 1', label: 'Circular deadzone', from: 'Off', to: expect.stringMatching(/^2 · /) });
    expect(diff).toHaveLength(2);
  });

  it('shows calibration, gains, toggle states, logic, module and light changes while omitting opaque bytes', () => {
    const b = demoBlock(), after = b.slice();
    after[0x80] = 129;
    after[0x81] = 143;
    after[0x82] = 255;
    after[0x83] = 31;
    after[0x10] |= 128;
    after[0xc0] = 17;
    after[0x334] = 0x82;
    setLogicType(after, 29, 4);
    setRgb(after, eventAt(51), 9, [7, 0, 4]);
    setRgb(after, gaugeAt(3), 5, [6, 5, 3]);
    after[0x737] ^= 1;
    const diff = profileDifferences(b, after);
    expect(diff).toContainEqual({ area: 'Sensor 1', label: 'Upper gain · KdHi', from: '180', to: '129' });
    expect(diff).toContainEqual({ area: 'Sensor 1', label: 'Lower gain · KdLo', from: '180', to: '143' });
    expect(diff).toContainEqual({ area: 'Sensor 1', label: 'Zero offset · Bias', from: '0', to: '-1' });
    expect(diff).toContainEqual({ area: 'USB', label: 'Extended keys F13–F24', from: 'Off', to: 'On' });
    expect(diff).toContainEqual(expect.objectContaining({ area: 'Curve 1', to: expect.stringContaining(' 17 ') }));
    expect(diff).toContainEqual({ area: 'Module 1', label: 'Register count', from: '4', to: '8' });
    expect(diff).toContainEqual({ area: 'Boolean 30', label: 'Operation', from: 'Off', to: 'XOR · 2' });
    expect(diff).toContainEqual({ area: 'LED event 52', label: 'Color 2 RGB', from: '0 / 0 / 0', to: '7 / 0 / 4' });
    expect(diff).toContainEqual({ area: 'Indicator 4', label: 'Downward RGB', from: '0 / 0 / 0', to: '6 / 5 / 3' });
    const opaque = b.slice(); opaque[0x737] ^= 1;
    expect(profileDifferences(b, opaque)).toEqual([]);
    expect(changedAssignments(b, opaque)).toEqual([]);
  });

  it('keeps throttle family labels distinct and preserves the byte view for invalid extended offsets', () => {
    const b = demoBlock(), after = b.slice();
    makeActive(after, 3, 'stecs');
    setType(after, 0xb10, 'stecs', 0, 4);
    const rows = profileDifferences(b, after, 'stecs');
    expect(rows).toContainEqual({ area: 'Set 1 · Detent 1', label: 'Detent type', from: 'Off', to: 'W' });
    expect(rows).toContainEqual({ area: 'Detents', label: 'Active set', from: '1', to: '4' });
    expect(profileDifferences(b, after).some(r => r.label === 'Detent type')).toBe(false);
    b[0xb0b] |= 128; after[0xb0b] |= 128; after[0xd80] = 255;
    expect(profileDifferences(b, after, 'tecs')).toContainEqual(expect.objectContaining({ label: 'Active set' }));
  });

  it('shows an encoder extension, a continuation byte and a changed virtual hat destination', () => {
    const b = demoBlock(), ext = extensionEntry(0);
    b[ext] = 1;
    b.set([0x74, 255], logicalEntry(9));
    const after = b.slice();
    after[ext + 1] = 6;
    after[physicalEntry(1)] = 60;
    after[logicalEntry(9) + 1] = 7;
    const rows = changedAssignments(b, after);
    expect(rows).toHaveLength(2);
    expect(rows[0].n).toBe(1);
    expect(rows[0].to).toContain('Pulse length (ms) 60');
    expect(rows[0].to).toContain('Modifier 1 first output 61');
    expect(rows[1].to).toContain('Virtual controller 2');
  });

  it.each(profileSizes)('never looks for extensions outside a %i-byte block, including newer firmware words', size => {
    const b = demoBlock().slice(0, size);
    assignPhysical(b, 127, 'dependent');
    const settings = physicalSettings(b, 127);
    expect(field(settings, 'Master line').read(b)).toBe(127);
    expect(settings.some(f => f.label === 'Press delay (ms)')).toBe(size === 4096);
    expect(deviceReport('sample', b, b, new Map()).buttons[127].physical).toBe('Dependent button');
    for (const value of [0, 1, 0x5e, 0x61, 0x7e, 0xff]) {
      const after = b.slice(); after.fill(value, 10);
      const rows = [...profileDifferences(b, after), ...changedAssignments(b, after)];
      expect(rows.every(r => typeof r.from === 'string' && typeof r.to === 'string')).toBe(true);
    }
    expect(profileDifferences(b, b)).toEqual([]);
  });
});
