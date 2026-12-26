import { describe, expect, it, vi } from 'vitest';
import { connectDemo } from '../session';
import { ModifierRelay, modifierIssue, runModifiers } from '../zlink';
import { SHIFT_MASK, shiftFrame } from './busFrames';
import { MockStick } from './mock';
import { ModifierKeys, modifiers, shiftBit } from './modifiers';

describe('host modifiers', () => {
  it('maps exactly nine bits and combines simultaneous and mirrored keys without repeat events', () => {
    expect(modifiers.map((_, i) => shiftBit(i)).reduce((a, b) => a | b)).toBe(SHIFT_MASK);
    for (const n of [-1, NaN, 1.5, 9]) expect(() => shiftBit(n)).toThrow();
    const keys = new ModifierKeys([{ key: 'Alt', index: 1 }, { key: 'Tab', index: 8 }]);
    expect(keys.change('KeyQ', true)).toBeUndefined();
    expect(keys.change('AltLeft', true)).toBe(2);
    expect(keys.change('AltLeft', true)).toBeUndefined();
    expect(keys.change('AltRight', true)).toBe(2);
    expect(keys.change('Tab', true)).toBe(0x4002);
    expect(keys.change('AltLeft', false)).toBe(0x4002);
    expect(keys.change('AltRight', false)).toBe(0x4000);
    keys.clear();
    expect(keys.change('Tab', false)).toBeUndefined();
    const both = new ModifierKeys([{ key: 'Control', index: 0 }, { key: 'Control', index: 3 }]);
    expect(both.change('ControlLeft', true)).toBe(0x201);
    expect(both.change('ControlLeft', false)).toBe(0);
  });

  it('uses only stored global flags, merges input sources and sends one neutral report on shutdown', async () => {
    const stick = new MockStick();
    const send = vi.spyOn(stick, 'sendBus');
    const relay = new ModifierRelay(stick, 0x7f00);
    relay.update('keyboard', 0x4000);
    relay.start();
    relay.update('keyboard', 3);
    relay.update('switches', 0x4001);
    relay.update('keyboard', 0x4002);
    relay.update('external', 0x100);
    relay.update('switches', 0);
    relay.update('keyboard', 0);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(relay.sent).toBe(4);
    expect(stick.busShifts).toBe(0x100);
    const stopped = relay.close();
    expect(stopped).toBe(relay.close());
    relay.update('keyboard', 0x200);
    await stopped;
    expect(send.mock.calls.map(([data]) => data)).toEqual([0, 0x4000, 0x4100, 0x100, 0].map(shiftFrame));
    expect(stick.busShifts).toBe(0);
    expect(stick.writes).toBe(0);
  });

  it('refuses missing, mixed and disabled endpoints, locks the unit, and still releases after interruption', async () => {
    const s = await connectDemo(false, undefined, 'gnx');
    expect(modifierIssue({ ...s, transport: undefined })).toContain('0x58');
    expect(modifierIssue({ ...s, source: 'device' })).toContain('Simulated');
    expect(modifierIssue({ ...s, source: 'file' })).toContain('Connect');
    expect(modifierIssue(await connectDemo())).toContain('Enable');
    const stick = s.transport as MockStick;
    await expect(runModifiers(s, vi.fn(), async relay => {
      await expect(runModifiers(s, vi.fn(), vi.fn())).rejects.toThrow('Another operation');
      relay.update('switches', 0x200);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(stick.busShifts).toBe(0x200);
      return 'interrupted';
    })).rejects.toThrow('interrupted');
    expect(stick.busShifts).toBe(0);
    expect(stick.writes).toBe(0);
  });

  it('discards queued switches on stop and waits for an outstanding write before the final release', async () => {
    const stick = new MockStick();
    let resume!: () => void;
    const send = vi.spyOn(stick, 'sendBus').mockImplementationOnce(() => new Promise<void>(ok => { resume = ok; }));
    const relay = new ModifierRelay(stick, 3);
    relay.start();
    relay.update('keyboard', 1);
    const closing = relay.close();
    expect(send).toHaveBeenCalledOnce();
    resume();
    await closing;
    expect(send.mock.calls.map(([data]) => data)).toEqual([shiftFrame(0), shiftFrame(0)]);
  });

  it('propagates USB output and final release failures', async () => {
    for (const stuck of [true, false]) {
      const stick = new MockStick(), send = vi.spyOn(stick, 'sendBus');
      if (stuck) send.mockRejectedValue(new Error('failed'));
      else send.mockRejectedValueOnce(new Error('failed'));
      const relay = new ModifierRelay(stick, 3);
      relay.start();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(relay.signal.aborted).toBe(true);
      await expect(relay.close()).rejects.toThrow(stuck ? 'Reconnect the controller' : 'failed');
      expect(send).toHaveBeenCalledTimes(2);
    }
  });
});
