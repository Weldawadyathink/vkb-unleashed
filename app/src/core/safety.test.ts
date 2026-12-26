import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyToStick, checkPrimary, checkStick, connectDemo, exclusive, initialRead, noteUnchecked, readDevice, type Session } from '../session';
import { BLOCK_SIZE, blockCrcOk, cfgEncrypt, loadBlockFile, readProfile, withFixedCrc, writeRefusal } from './block';
import { deleteProfile, getProfile, KEEP_BACKUPS, listProfiles, saveBackup, saveProfile, updateProfile } from './library';
import { demoBlock, MockStick } from './mock';
import { FRAME, REPORT_ID, Stick } from './protocol';
import { hasSizedReport, isController, openHidDevice, requestStick, WebHidTransport } from './webhid';

afterEach(() => vi.unstubAllGlobals());

describe('untrusted imports', () => {
  it.each([0, 1, 4, 11, 4095, 4097, 65536])('rejects %i bytes before reading a file into memory', async length => {
    const read = vi.fn();
    await expect(readProfile({size: length, arrayBuffer: read} as unknown as Blob)).rejects.toThrow(/bytes/);
    expect(read).not.toHaveBeenCalled();
    expect(() => loadBlockFile(new Uint8Array(length))).toThrow(/bytes/);
  });

  it('validates a raw device dump without repairing its checksum', () => {
    const original = demoBlock();
    const loaded = loadBlockFile(original);
    loaded[41] ^= 2;
    expect(blockCrcOk(original)).toBe(true);
    expect(() => loadBlockFile(loaded)).toThrow(/checksum/);
    expect(() => loadBlockFile(new Uint8Array(BLOCK_SIZE).fill(0xff))).toThrow();
    expect(writeRefusal(loaded, original)).toMatch(/damaged/);
    expect(blockCrcOk(new Uint8Array())).toBe(false);
  });

  it('does not let an import set a different device header', () => {
    const original = demoBlock(), changed = original.slice();
    changed[3] ^= 1;
    expect(writeRefusal(original, changed)).toMatch(/header/);
  });
});

describe('HID variants', () => {
  const device = (productId = 0x200, reportId = REPORT_ID) => ({
    vendorId: 0x231d, productId, collections: [{ children: [{ featureReports: [{ reportId, items: [{ reportCount: FRAME, reportSize: 8 }] }] }] }],
  } as HIDDevice);

  it('only accepts the configuration interface, including nested HID collections', () => {
    expect(isController(device())).toBe(true);
    expect(isController(device(0x0915))).toBe(false);
    expect(isController(device(0x200, 9))).toBe(false);
    expect(isController(device(0))).toBe(false);
    expect(isController({ ...device(), vendorId: 0x8888 } as HIDDevice)).toBe(false);
  });

  it('measures flattened reports in bits without rounding up or accepting a matching child fragment', () => {
    const descriptor = (bits: number) => ({ featureReports: [{ reportId: REPORT_ID,
      items: [{ reportSize: 8, reportCount: 127 }, { reportSize: bits, reportCount: 1 }] }] });
    const check = (...items: HIDCollectionInfo[]) => hasSizedReport(items, 'featureReports', REPORT_ID, FRAME);
    expect(check({ ...descriptor(8), children: [descriptor(7)] })).toBe(true);
    expect(check({ ...descriptor(9), children: [descriptor(8)] })).toBe(false);
    expect(check(descriptor(7))).toBe(false);
    expect(check(descriptor(8), descriptor(8))).toBe(false);
    expect(check({ children: [descriptor(8)] })).toBe(true);
    expect(check({ featureReports: [{ reportId: REPORT_ID }] })).toBe(false);
    expect(check({ featureReports: [{ reportId: REPORT_ID, items: [] }] })).toBe(false);
    expect(check({ featureReports: [{ reportId: REPORT_ID,
      items: [{ reportSize: 8, reportCount: FRAME }, { reportSize: 0, reportCount: 1 }] }] })).toBe(false);
  });

  it('rejects wrong lengths and ambiguous picks before opening an interface or sending a command', async () => {
    const open = vi.fn(), sendFeatureReport = vi.fn();
    const bad = Object.assign(device(), { open, sendFeatureReport, collections: [
      { featureReports: [{ reportId: REPORT_ID, items: [{ reportSize: 8, reportCount: 272 }] }] },
    ] });
    const valid = Object.assign(device(), { opened: false, open, sendFeatureReport, close: async () => {} });
    open.mockImplementation(async () => { valid.opened = true; });
    const hid = Object.assign(new EventTarget(), { requestDevice: vi.fn().mockResolvedValueOnce([bad])
      .mockResolvedValueOnce([valid, device(0x201)]).mockResolvedValueOnce([bad, valid]) });
    vi.stubGlobal('navigator', { hid });
    await expect(requestStick()).rejects.toThrow(/128-byte/);
    await expect(requestStick()).rejects.toThrow(/Several/);
    expect(open).not.toHaveBeenCalled();
    const t = await requestStick();
    expect(t?.device).toBe(valid);
    await expect(t!.send(new Uint8Array(FRAME - 1))).rejects.toThrow(/size/);
    expect(sendFeatureReport).not.toHaveBeenCalled();
    await t!.close();
  });

  it('handles report IDs and DataView offsets and releases the disconnect listener', async () => {
    const hid = new EventTarget();
    vi.stubGlobal('navigator', { hid });
    const d = Object.assign(device(), { opened: true, close: async () => {} }), bytes = new Uint8Array(FRAME + 2);
    bytes.set([0, REPORT_ID, 0xa5]);
    let view = new DataView(bytes.buffer, 1);
    d.receiveFeatureReport = async () => view;
    const t = new WebHidTransport(d);
    expect((await t.receive())[0]).toBe(0xa5);
    view = new DataView(bytes.buffer, 2);
    expect((await t.receive())[0]).toBe(0xa5);
    view = new DataView(bytes.buffer);
    await expect(t.receive()).rejects.toThrow(/report/);
    await t.close();
    await expect(t.receive()).rejects.toThrow(/disconnected/);
  });

  it('reuses a live handle when the same controller is picked again', async () => {
    const d = Object.assign(device(), { opened: true, close: vi.fn(async () => {}) });
    const hid = Object.assign(new EventTarget(), { requestDevice: async () => [d] });
    vi.stubGlobal('navigator', { hid });
    const t = new WebHidTransport(d);
    expect(await requestStick(t)).toBe(t);
    await expect(requestStick()).rejects.toThrow(/already open/);
    expect(d.close).not.toHaveBeenCalled();
    await t.close();
    expect(d.close).toHaveBeenCalledTimes(1);
  });

  it('keeps a late HID open isolated from other tools until the abandoned handle closes', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('navigator', { hid: new EventTarget() });
      let finish!: () => void;
      const d = Object.assign(device(), { opened: false, close: vi.fn(async () => {}),
        open: vi.fn(() => new Promise<void>(resolve => { finish = resolve; })) });
      const pending = expect(openHidDevice(d, 20)).rejects.toThrow(/stopped answering/);
      await expect(openHidDevice(d)).rejects.toThrow(/already open/);
      await vi.advanceTimersByTimeAsync(25);
      await pending;
      await expect(openHidDevice(d)).rejects.toThrow(/already open/);
      expect(d.open).toHaveBeenCalledTimes(1);
      finish();
      await vi.advanceTimersByTimeAsync(1);
      expect(d.close).toHaveBeenCalledTimes(1);
      d.open.mockImplementationOnce(async () => { d.opened = true; });
      await openHidDevice(d);
      expect(d.open).toHaveBeenCalledTimes(2);
      expect(d.close).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });

  it('rejects malformed, truncated and interrupted transfers', async () => {
    for (const mode of ['short', 'size', 'continued', 'crc'] as const) {
      const t = new MockStick();
      const receive = t.receive.bind(t);
      t.receive = async () => {
        const r = await receive();
        if (r[1] === 0xcb) {
          if (mode === 'short') return r.subarray(0, 20);
          if (mode === 'size') r[2]--;
          if (mode === 'crc') r[10] ^= 1;
        } else if (mode === 'continued' && r[0] !== 0x5a) return r.subarray(0, 24);
        return r;
      };
      await expect(readDevice(t)).rejects.toThrow(/frame|bytes|CRC/);
      expect(t.writes).toBe(0);
    }
  });

  it('times out a feature read that never resolves', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('navigator', { hid: new EventTarget() });
      const d = Object.assign(device(), { opened: true, close: async () => {} });
      d.receiveFeatureReport = () => new Promise(() => {});
      const pending = expect(new WebHidTransport(d).receive()).rejects.toThrow(/stopped answering/);
      await vi.advanceTimersByTimeAsync(1600);
      await pending;
    } finally { vi.useRealTimers(); }
  });
});

describe('transactions', () => {
  const changed = (s: Session) => {
    const next = s.original.slice();
    next[0x14] ^= 1;
    return next;
  };
  it('rejects a different unit even with an identical model, firmware and configuration', async () => {
    const session = await connectDemo();
    const other = new MockStick();
    other.token[4] ^= 1;
    await expect(checkStick(session, other)).rejects.toThrow(/different physical/);
    expect(session.transport).not.toBe(other);
    session.transport = other;
    await expect(applyToStick(session, changed(session), () => {})).rejects.toThrow(/different physical/);
    expect(other.writes).toBe(0);
    expect(other.commands).toEqual([]);
  });

  it('blocks overlapping operations, changed settings, changed model and empty writes', async () => {
    const s = await connectDemo(), mock = s.transport as MockStick;
    await exclusive(s, () => expect(checkStick(s)).rejects.toThrow(/operation/));
    await expect(applyToStick(s, s.original, () => {})).rejects.toThrow(/No changes/);
    mock.flash[2]++;
    await expect(applyToStick(s, changed(s), () => {})).rejects.toThrow(/changed/);
    mock.flash = withFixedCrc(changed(s));
    await expect(applyToStick(s, changed(s), () => {})).rejects.toThrow(/changed/);
    expect(mock.writes).toBe(0);
  });

  it('compares a primary with the last read without overwriting the addressed spare or changing the active profile', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const original = s.original.slice(), primary = withFixedCrc(changed(s));
    t.slots.set(2, original);
    t.slot = 2;
    t.flash = primary;
    expect((await checkStick(s)).drift).toEqual([]);
    expect(t.commands).toEqual([]);
    const compared = await checkPrimary(s);
    expect(compared.differentSelection).toBe(true);
    expect(compared.stored).toEqual(primary);
    expect(s.original).toEqual(original);
    expect(t.flash).toEqual(primary);
    expect(t.slots.get(2)).toEqual(original);
    expect(t.commands).toEqual([{ name: 'profile', arg: 0 }]);
    expect(t.activeSlot).toBe(0);
    expect(t.writes).toBe(0);
    expect(s.checked?.ok).toBe(false);
    expect(s.slotPending).toBe(false);
    expect((await checkPrimary(s)).differentSelection).toBe(false);
  });

  it('checks identity, generation and incompatible selections before sending a manual selector', async () => {
    for (const failure of ['unit', 'old', 'version', 'checksum', 'unsupported'] as const) {
      const s = await connectDemo(), t = s.transport as MockStick;
      if (failure === 'unit') t.token[4] ^= 1;
      if (failure === 'old') { s.original.set([0x9e, 0x21], 8); s.original = withFixedCrc(s.original); }
      if (failure === 'version') { t.flash[8] ^= 1; t.flash = withFixedCrc(t.flash); }
      if (failure === 'checksum') t.flash[4] ^= 1;
      if (failure === 'unsupported') s.usbVersionMismatch = true;
      await expect(checkPrimary(s)).rejects.toThrow();
      expect(t.commands).toEqual([]);
      expect(t.writes).toBe(0);
    }
  });

  it('leaves a failed or incompatible primary read pending until a fresh check', async () => {
    for (const failure of ['wrong type', 'checksum', 'interrupt'] as const) {
      const s = await connectDemo(), t = s.transport as MockStick;
      t.slots.set(2, s.original.slice());
      t.slot = 2;
      if (failure === 'wrong type') { t.flash[2] ^= 1; t.flash = withFixedCrc(t.flash); }
      if (failure === 'checksum') t.flash[4] ^= 1;
      const send = t.send.bind(t);
      if (failure === 'interrupt') t.send = async data => {
        if (data[1] === 0x5a && data[2] === 0x17) throw new Error('USB interrupted');
        await send(data);
      };
      await expect(checkPrimary(s)).rejects.toThrow();
      expect(s.checked?.ok).toBe(false);
      expect(s.slotPending).toBe(true);
      await expect(applyToStick(s, changed(s), () => {})).rejects.toThrow(/verification/);
      expect(t.writes).toBe(0);
      t.send = send;
      t.flash = s.original.slice();
      await checkStick(s);
      expect(s.slotPending).toBe(false);
      expect(s.checked?.ok).toBe(true);
    }
  });

  it('targets primary even when an identical spare was left addressed by another session', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const spare = s.original.slice();
    t.slots.set(2, spare.slice());
    t.slot = 2;
    const wanted = withFixedCrc(changed(s));
    await expect(applyToStick(s, wanted, () => {})).resolves.toEqual(wanted);
    expect(t.flash).toEqual(wanted);
    expect(t.slots.get(2)).toEqual(spare);
  });

  it('rejects a different primary hidden by a stale selection before a mask or game check', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const wanted = changed(s);
    t.slots.set(2, s.original.slice());
    t.slot = 2;
    t.flash = withFixedCrc(wanted);
    const confirmGame = vi.fn(async () => true);
    await expect(applyToStick(s, wanted, () => {}, undefined, { confirmGame })).rejects.toThrow(/primary profile differs/);
    expect(confirmGame).not.toHaveBeenCalled();
    expect(t.commands).toEqual([{ name: 'profile', arg: 0 }]);
    expect(t.writes).toBe(0);
    expect(s.slotPending).toBe(true);
    expect(s.checked?.ok).toBe(false);
    await expect(applyToStick(s, wanted, () => {})).rejects.toThrow(/needs verification/);
    expect((await checkStick(s)).drift.length).toBeGreaterThan(0);
    expect(s.slotPending).toBe(true);
  });

  it.each([1, 2])('requires a fresh check after primary selector %i is interrupted', async failAt => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const send = t.send.bind(t);
    let attempts = 0;
    t.send = async data => {
      if (data[1] === 0x5a && data[2] === 0x17 && ++attempts === failAt) throw new Error('USB interrupted');
      await send(data);
    };
    await expect(applyToStick(s, changed(s), () => {})).rejects.toThrow(/interrupted/);
    expect(t.writes).toBe(0);
    expect(s.slotPending).toBe(true);
    expect(s.checked?.ok).toBe(false);
    await checkStick(s);
    expect(s.slotPending).toBe(false);
    expect(s.checked?.ok).toBe(true);
    expect(attempts).toBe(failAt + 1);
  });

  it('selects primary again after checking the foreground game', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const spare = t.slots.get(2)!.slice();
    const wanted = withFixedCrc(changed(s));
    const confirmGame = async () => { t.slot = 2; return true; };
    await expect(applyToStick(s, wanted, () => {}, undefined, { confirmGame })).resolves.toEqual(wanted);
    expect(t.flash).toEqual(wanted);
    expect(t.slots.get(2)).toEqual(spare);
    expect(t.commands).toEqual([0, 0, 0].map(arg => ({ name: 'profile', arg })));
  });

  it('addresses primary for read-back even if the selector changes at restart', async () => {
    const s = await connectDemo(true), t = s.transport as MockStick;
    const wanted = withFixedCrc(changed(s));
    const pick = async () => {
      t.slots.set(2, wanted);
      t.flash = s.original.slice();
      t.slot = 2;
      return t;
    };
    await expect(applyToStick(s, wanted, () => {}, pick)).rejects.toThrow(/does not hold/);
    expect(t.slot).toBe(0);
    expect(s.checked?.ok).toBe(false);
    expect(t.writes).toBe(1);
  });

  it('never settles an interrupted write against an identical spare on reconnect', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
    const s = await connectDemo(), t = s.transport as MockStick;
    const wanted = withFixedCrc(changed(s));
    noteUnchecked({ wanted, at: Date.now() }, s.unit);
    t.slots.set(2, wanted);
    t.slot = 2;
    const read = await initialRead(t, BLOCK_SIZE);
    expect(read.block).toEqual(s.original);
    expect(read.late).toMatchObject({ ok: false });
    expect(t.commands).toEqual([{ name: 'profile', arg: 0 }]);
    expect(data.size).toBe(1);
    t.flash = wanted;
    t.slot = 2;
    const confirmed = await initialRead(t, BLOCK_SIZE);
    expect(confirmed.late).toMatchObject({ ok: true });
    expect(data.size).toBe(0);
    await initialRead(t, BLOCK_SIZE);
    expect(t.commands).toHaveLength(2);
  });

  it('keeps ordinary checks free of selectors and skips them on pre-slot firmware', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    await checkStick(s);
    expect(t.commands).toEqual([]);
    t.flash.set([0x9e, 0x21], 8);
    t.flash = withFixedCrc(t.flash);
    s.original = t.flash.slice();
    const wanted = withFixedCrc(changed(s));
    await expect(applyToStick(s, wanted, () => {})).resolves.toEqual(wanted);
    expect(t.commands).toEqual([]);
  });

  it('rejects bad lengths before issuing a feature write', async () => {
    const t = new MockStick();
    const send = vi.spyOn(t, 'send');
    await expect(new Stick(t).writeBlock(t.token, new Uint8Array(5))).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });

  it('does not retry an interrupted write', async () => {
    const s = await connectDemo(), t = s.transport as MockStick;
    const send = t.send.bind(t);
    let writes = 0;
    t.send = async data => {
      if (data[0] === 0xa5 && data[1] === 0xa4) {
        writes++;
        throw new Error('USB interrupted');
      }
      return send(data);
    };
    await expect(applyToStick(s, changed(s), () => {})).rejects.toThrow(/interrupted/);
    expect(writes).toBe(1);
    expect(s.checked?.ok).toBe(false);
  });
});

describe('local profile library', () => {
  it('round-trips, edits and removes local copies without mutating the source', async () => {
    const s = await connectDemo();
    await expect(saveProfile(s, s.original, '   ')).rejects.toThrow(/name/);
    const saved = await saveProfile(s, s.original, '  Flight  ', 'test');
    const file = cfgEncrypt(s.original);
    const edited = await updateProfile(saved.id, 'Space', 'test2');
    expect(edited).toMatchObject({ name: 'Space', description: 'test2', file });
    expect((await getProfile(saved.id)).file).toEqual(file);
    await deleteProfile(saved.id);
    await expect(getProfile(saved.id)).rejects.toThrow(/no longer/);
  });

  it('verifies backups and rotates only this unit’s previous backups', async () => {
    const s = await connectDemo();
    const normal = await saveProfile(s, s.original, 'Default');
    const other = await saveBackup({ ...s, unit: 'other' }, s.original, 'Test');
    for (let i = 0; i < KEEP_BACKUPS + 2; i++) {
      const block = s.original.slice();
      block[0x14] = i;
      await saveBackup(s, withFixedCrc(block), 'Test ' + i);
    }
    const all = await listProfiles();
    expect(all.length).toBe(KEEP_BACKUPS + 2);
    expect(all.map(p => p.id)).toEqual(expect.arrayContaining([normal.id, other.id]));
    await expect(updateProfile(other.id, 'Oops', '')).rejects.toThrow(/editable/);
  });
});
