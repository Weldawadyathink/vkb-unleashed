import { describe, expect, it, vi } from 'vitest';
import { checkController } from '../controllerCheck';
import { connectDemo, exclusive, openFile, type Session } from '../session';
import { slotStatus } from './activeSlot';
import { withFixedCrc } from './block';
import { demoBlock, MockStick } from './mock';

const run = (s: Session, ram = true, macros = true) => checkController(s, { ram, macros }, () => {});

describe('read-only controller diagnostics', () => {
  it.each([1024, 2048, 4096])('uses only identity and flash reads by default (%i bytes)', async size => {
    const s = await connectDemo(false, withFixedCrc(demoBlock().slice(0, size)));
    const t = s.transport as MockStick;
    const send = vi.spyOn(t, 'send');
    const before = s.checked;
    const report = await run(s, false, false);
    expect(report.results.map(r => r.status)).toEqual(['pass', 'pass', 'pass']);
    expect(report.results.map(r => r.retries)).toEqual([1, 1, undefined]);
    expect(send.mock.calls.map(([frame]) => frame[1])).toEqual([0xcb, 0xc2, 0xc2, 0xcb, 0xc2, 0xc2]);
    expect(report.bytes).toBe(size);
    expect(s.checked).toBe(before);
  });

  it('never copies values, labels, identifiers or payloads into the report, and detaches the observer', async () => {
    const s = await connectDemo();
    const t = s.transport as MockStick;
    s.labels = new Map([[0, 'private label']]);
    s.name = 'identifying name';
    const off = vi.fn();
    t.onInput = listener => {
      listener(-1, Uint8Array.of(255));
      listener(5, new Uint8Array(2050));
      listener(8, Uint8Array.of(0xad, 0xbe, 0xef));
      listener(8, Uint8Array.of(0xde, 0xad, 0xbe, 0xef));
      return off;
    };
    const send = vi.spyOn(t, 'send');
    const report = await run(s);
    const text = JSON.stringify(report);
    expect(text).not.toMatch(/identifying|private|11223344|173,190|serial|unit|token|name|label/i);
    expect(text).not.toContain(s.unit);
    expect(report.source).toBe('simulation');
    expect(report.inputs).toEqual([{ id: 8, count: 2, minBytes: 3, maxBytes: 4 }]);
    expect(report.results.map(r => r.status)).toEqual(new Array(5).fill('pass'));
    expect(send.mock.calls.map(([frame]) => frame[1])).toEqual([0xcb, 0xc2, 0xc2, 0xcb, 0xc2, 0xc2, 0xcb, 0xc3, 0xc3, 0xc6, 0xc6]);
    expect(off).toHaveBeenCalledOnce();
    expect(t.writes + t.macroWrites + t.commands.length + t.busReports + t.linkReports).toBe(0);
  });

  it('stops on identity mismatch, invalid checksum, or drift, without copying the raw error', async () => {
    for (const fault of ['identity', 'checksum', 'changed', 'transfer']) {
      const s = await connectDemo();
      const t = s.transport as MockStick;
      if (fault === 'identity') t.token[0] ^= 0x10;
      if (fault === 'checksum' || fault === 'changed') t.flash[121] ^= 0x10;
      if (fault === 'changed') t.flash = withFixedCrc(t.flash);
      if (fault === 'transfer') t.receive = async () => { throw new Error('confidential serial AABB'); };
      const send = vi.spyOn(t, 'send');
      const report = await run(s);
      expect(report.results[0]).toMatchObject({ step: 'flash', status: 'failed', fault });
      expect(report.results.slice(1).every(r => r.status === 'skipped')).toBe(true);
      expect(JSON.stringify(report)).not.toContain('AABB');
      expect(send.mock.calls.length).toBeLessThanOrEqual(3);
      if (fault === 'changed') expect(s.checked?.ok).toBe(false);
    }
  });

  it('reports a RAM difference without treating it as a corrupt read and detects an unstable bank', async () => {
    const s = await connectDemo();
    const t = s.transport as MockStick;
    const send = t.send.bind(t);
    t.send = async frame => {
      if (frame[1] === 0xc3) {
        t.flash[122] = s.original[122] ^ 8;
        t.flash = withFixedCrc(t.flash);
      }
      if (frame[1] === 0xc6) t.macros[0] ^= 1;
      return send(frame);
    };
    const report = await run(s);
    expect(report.results[3]).toMatchObject({ step: 'ram', status: 'different' });
    expect(report.results[4]).toMatchObject({ step: 'macros', status: 'failed', fault: 'mismatch' });
    expect(t.writes + t.macroWrites).toBe(0);
  });

  it('respects busy, interrupted, active-slot and file-only states without sending a command', async () => {
    const s = await connectDemo();
    const t = s.transport as MockStick;
    const send = vi.spyOn(t, 'send');
    await expect(run(openFile('example', s.original))).rejects.toThrow(/Connect a controller/);
    await exclusive(s, () => expect(run(s)).rejects.toThrow(/Another operation/));
    for (const field of ['slotPending', 'calibrationPending', 'maskPending'] as const) {
      s[field] = true;
      expect((await run(s)).results[0].fault).toBe('pending');
      s[field] = false;
    }
    slotStatus(t).reported = 2;
    expect((await run(s)).results[0].fault).toBe('active');
    expect(send).not.toHaveBeenCalled();
  });
});
