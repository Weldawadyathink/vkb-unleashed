import { describe, expect, it } from 'vitest';
import { rowSends } from './chart';
import { type DemoKey, DEMOS, demoKeys } from './demoCatalog';
import { demoProfile } from './demoProfiles';
import { usbSettings, virtualBus, virtualEncoders } from './device';
import { parseInput } from './input';
import { exportDefinition, newDial, suggestDefinition } from './mobiflight';
import { demoBlock, MockStick } from './mock';
import { logicalAxisBase, logicalEntry, physicalEntry } from './schema';
import { wiring } from './wiring';

function example(key: DemoKey = 'gladiator') {
  const { stock } = demoProfile(key), { name, pid } = DEMOS[key];
  return suggestDefinition(stock, wiring(stock, pid), name, pid);
}

describe('MobiFlight controller definitions', () => {
  it('maps trigger stages to joystick usages and qualifies buttons and axes in separate name spaces', () => {
    const d = example(), file = exportDefinition(d);
    expect(file.VendorId).toBe('0x231D');
    expect(file.ProductId).toBe('0x0200');
    expect(file.Inputs[0]).toEqual({ Id: 1, Type: 'Button', Label: 'Trigger 1' });
    expect(file.Inputs[1]).toEqual({ Id: 2, Type: 'Button', Label: 'Trigger 2' });
    expect(file.Inputs.filter(input => input.Type === 'Axis').map(a => a.Id)).toEqual([48, 49, 53, 50, 51, 52]);
    expect(file.Outputs.map(o => [o.Byte, o.Bit, o.Id])).toEqual([
      [0, 0, 'Sys.Blue'], [0, 1, 'Sys.Red'], [10, 0, 'SCG.Oval.Red'], [10, 1, 'SCG.Oval.Green'], [10, 2, 'SCG.Oval.Blue'], [11, 0, 'SCG.Round'],
    ]);
    d.inputs[47].enabled = true;
    expect(exportDefinition(d).Inputs.filter(r => r.Id === 48)).toHaveLength(2);
  });

  it('applies shifted routes, respects two-button assignments in reports and the simulator and rejects hidden or duplicate axis usages', () => {
    const b = demoBlock();
    b.set([128 | 77, 25], logicalEntry(9));
    b[physicalEntry(9)] = 128 | 66;
    b[physicalEntry(14)] = 0x49;
    b[logicalAxisBase(1)] &= ~32;
    b[logicalAxisBase(2) + 1] = 0;
    b[logicalAxisBase(3) + 1] = 15;
    const d = exportDefinition(suggestDefinition(b, wiring(b, 512), 'Stick', 512));
    expect(d.Inputs.filter(x => x.Type === 'Axis').map(x => x.Id)).toEqual([48, 51, 52]);
    expect(d.Inputs.find(r => r.Id === 78)?.Label).toBe('Trigger 1');
    expect(d.Inputs.find(r => r.Id === 26)?.Label).toContain('Trigger 1');
    expect(d.Inputs.find(r => r.Id === 67)?.Label).toContain('Shift 1');
    expect(rowSends(b, 10).buttons).toEqual([78, 26]);
    const mock = new MockStick({ block: b });
    mock.held.add(10);
    const hits: number[] = [];
    const stop = mock.onInput((id, bytes) => { if (id === 1) hits.push(...parseInput(bytes, 1).buttons); });
    stop();
    expect(hits).toEqual([26, 78]);
  });

  it('uses paired encoder events with zero-based channel IDs and edits only the two reporting bits', () => {
    const d = example();
    expect(d.encoders).toHaveLength(1);
    expect(exportDefinition(d).Inputs.some(i => i.Id >= 1000)).toBe(false);
    d.encoders.push(newDial(29));
    expect(exportDefinition(d).Inputs.slice(-2).map(i => i.Id)).toEqual([1290, 1295]);
    const b = demoBlock();
    b[0x327] = 0xef; b[0x13] = 0xdf;
    virtualBus.write(b, 1); virtualEncoders.write(b, 1);
    expect([b[0x13], b[0x327]]).toEqual([255, 255]);
    virtualBus.write(b, 0); virtualEncoders.write(b, 0);
    expect([b[0x13], b[0x327]]).toEqual([0xdf, 0xef]);
    b.set([0x84, 0x21], 8);
    expect(usbSettings(b)).not.toContain(virtualEncoders);
    b[8]++;
    expect(usbSettings(b)).toContain(virtualEncoders);
  });

  it('generates unique controller-specific LED IDs and colors', () => {
    for (const key of demoKeys) {
      const { Outputs } = exportDefinition(example(key));
      expect(new Set(Outputs.map(o => o.Id)).size).toBe(Outputs.length);
      expect(new Set(Outputs.map(o => o.Label)).size).toBe(Outputs.length);
      expect(new Set(Outputs.map(o => 4 * o.Byte + o.Bit)).size).toBe(Outputs.length);
    }
    const stecs = exportDefinition(example('stecs')), gnx = exportDefinition(example('gnx'));
    expect(stecs.Outputs).toContainEqual({ Id: 'STEM.On.Blue', Label: 'STEM On - Blue', Byte: 10, Bit: 0 });
    expect(gnx.Outputs).toContainEqual({ Id: 'SEM.GearR.Green', Label: 'SEM GearR - Green', Byte: 17, Bit: 0 });
    expect(gnx.Outputs).toContainEqual({ Id: 'FSMGA.VS.Red', Label: 'FSMGA VS - Red', Byte: 29, Bit: 1 });
  });

  it('blocks ambiguous identifiers, incomplete encoder pairs, invalid USB identity and empty selections', () => {
    const d = example(), check = () => exportDefinition(d);
    d.pid = '7h8';
    expect(check).toThrow(/product ID/);
    d.pid = '0x123A';
    d.leds[1].label = d.leds[0].label;
    expect(check).toThrow(/distinct/);
    d.leds[1].enabled = false;
    d.leds[0].number = 11;
    expect(check).toThrow(/LED numbers/);
    d.leds = [];
    d.encoders = [newDial(0), newDial(0)];
    expect(check).toThrow(/encoder numbers/);
    d.encoders[1].enabled = false; d.encoders[0].increase = ' ';
    expect(check).toThrow(/increase label/);
    d.encoders = []; d.inputs = [];
    expect(check).toThrow(/at least one/);
  });
});
