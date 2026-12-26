import { describe, expect, it } from 'vitest';
import { ngExample } from '../../tests/v20Peer';
import { checkValues, field } from './testFields';
import { ngGripLines, ngGripPlan, ngGripRecords } from './v20Grip';
import { routingFields, routingPlan } from './v20Routing';

describe('V20 grip positions', () => {
  const triggerAt = 3072 + 696, brakeAt = 3072 + 701;
  const trigger = ngGripRecords[0], brake = ngGripRecords[1];

  it('round-trips every field, including the split threshold and upper axis, while preserving adjacent data', () => {
    const b = ngExample();
    b.set([0, 0, 0, 0xf8, 0xa5, 0, 0xc0, 0xe0, 0x5a], triggerAt);
    const original = b.slice();
    for (const record of ngGripRecords) checkValues(b, record.fields);
    for (const [name, value] of Object.entries({
      'Enable folding trigger': 1, 'Trigger axis': 32, 'First trigger line': 125, Safe: 1, 'Fire 1': 1,
      'Fire 2': 1, Armed: 1, 'Pulse on Safe and Armed': 1, 'Fire mode': 2, 'Armed threshold': 13, 'Fire threshold': 5,
    })) field(trigger.fields, name).write(b, value);
    expect(b.slice(triggerAt, brakeAt)).toEqual(Uint8Array.of(191, 249, 239, 253, 165));
    for (const [name, value] of Object.entries({
      'Enable brake lever': 1, 'Brake axis': 31, 'First brake line': 81, 'Low limit': 1, 'High limit': 1, 'Brake pulse': 1, 'Brake threshold': 6,
    })) field(brake.fields, name).write(b, value);
    expect(b.slice(brakeAt, brakeAt + 4)).toEqual(Uint8Array.of(161, 247, 254, 90));
    expect(ngGripLines(b).filter(c => c.active).map(c => c.number)).toEqual([125, 126, 127, 128, 81, 82, 83]);
    expect(ngGripPlan(b, routingPlan(b)).flatMap(c => c.issues)).toEqual([]);
    expect(b.slice(0, triggerAt)).toEqual(original.slice(0, triggerAt));
    expect(b.slice(brakeAt + 3)).toEqual(original.slice(brakeAt + 3));
    expect(() => field(trigger.fields, 'Trigger axis').write(b, 33)).toThrow();
    expect(() => ngGripLines(new Uint8Array(4096))).toThrow(/pair/);
  });

  it('preserves holes and checks collisions from the grip and the routing table', () => {
    const b = ngExample();
    const plan = () => ngGripPlan(b, routingPlan(b));
    trigger.enable.write(b, 1);
    expect(plan()[0].issues).toContain('Select at least one position to generate button events.');
    trigger.first.write(b, 126);
    field(trigger.fields, 'Armed').write(b, 1);
    expect(plan()[0].issues.join(' ')).toContain('outside');
    trigger.first.write(b, 50);
    brake.enable.write(b, 1);
    brake.first.write(b, 52);
    field(brake.fields, 'Low limit').write(b, 1);
    expect(plan()[0].issues).toContain('Armed shares line 53 with Low limit.');
    expect(plan()[1].issues).toContain('Low limit shares line 53 with Armed.');
    const z = routingFields(b, 'Zones', 5);
    field(z, 'Conversion').write(b, 3);
    field(z, 'Zones').write(b, 6);
    field(z, 'First virtual button').write(b, 50);
    expect(plan()[0].issues).toContain('Armed shares line 53 with Zones 6.');
    expect(routingPlan(b)[13].issues).toContain('Shares virtual button 53 with Armed.');
    expect(routingPlan(b)[13].issues).not.toContain('Shares virtual button 50 with Safe.');
    trigger.enable.write(b, 0); brake.enable.write(b, 0);
    expect(routingPlan(b)[13].issues).toEqual([]);
    expect(plan().flatMap(p => p.issues)).toEqual([]);
  });
});
