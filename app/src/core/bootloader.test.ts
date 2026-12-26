import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { Bootloader } from './bootloader';
import { isLoader, requestBootloader } from './bootHid';
import { crc32Stm32, fromHex } from './bytes';
import { DEVELOPER_MODELS, DEVELOPER_VERSION, firmwareData, infoRecord, MODELS, modelCandidates, openFirmware,
  PACK_SIZE, PACK_VERSION, sha256, validateRecords, type FirmwareImage } from './firmware';
import { CATALOG } from './firmware-catalog';
import { firmwareGuides, firmwareMatch, guidedModels, hardwareNote, mounts } from './firmwareGuide';
import { rehearsalImage, VirtualLoader } from './virtualLoader';
import { isController } from './webhid';
import { restartSize } from '../updateFirmware';
import { capabilities } from './metadata';

const token = fromHex('112233445566778857363220a1b2c3d4');
const unit = () => sha256(token.subarray(0, 12));
afterEach(() => vi.unstubAllGlobals());

it('only accepts single-block generations and matching firmware on restart', () => {
  const info = (name: string, version = 0x220c) => capabilities({ version, values: { 12: name } });
  for (const [gen, size] of [['XT2', 4096], ['XT', 2048], ['Classic', 1024]] as const)
    expect(restartSize(info(gen), 0x220c)).toBe(size);
  for (const gen of ['', 'V20', 'XT3']) expect(() => restartSize(info(gen))).toThrow(/format/);
  expect(() => restartSize(info('XT2'), 0x2229)).toThrow(/firmware version/);
});

describe('official firmware pack', () => {
  it('pins each model, family, size and compressed range', async () => {
    expect(new Set(MODELS.map(m => m.digest)).size).toBe(54);
    for (const [, , size, sha, start, length] of CATALOG) {
      expect(size % 272).toBe(192);
      expect(sha).toMatch(/^[0-9a-f]{64}$/);
      expect(start + length).toBeLessThan(PACK_SIZE);
    }
    expect(modelCandidates('Gladiator EVO R', 0x200).map(m => m.title)).toEqual(['Gladiator EVO']);
    expect(modelCandidates('Gladiator Omni L', 0x3201).map(m => m.title)).toEqual(['Gladiator EVO OTA']);
    expect(modelCandidates('STECS Mk II')).toHaveLength(2);
    expect(modelCandidates('Unknown')).toHaveLength(0);
    expect(modelCandidates('Gladiator MK.II', 0x0200).map(m => m.title)).toEqual(['Gladiator-MK2 KG12']);
    expect(modelCandidates('Gladiator-K', 0x0201).filter(m => m.title.startsWith('Gladiator-K'))).toHaveLength(6);
    expect(modelCandidates('Gunfighter', 0x125, PACK_VERSION, 'BlackBox Mk.III').map(m => m.title)).toEqual(['BlackBox Mk3 Unified']);
    expect(modelCandidates('VKBsim BB MK2').every(m => m.family === 'BlackBox MK2')).toBe(true);
    expect(modelCandidates('VKBsim BB MK2')).toHaveLength(13);
    expect(modelCandidates('Gladiator NXT', 0x200).map(m => m.title)).toEqual(['Gladiator NXT OTA', 'Gladiator NXT']);
    expect(modelCandidates('Gladiator NXT EVO', 0x200).map(m => m.title)).toEqual(['Gladiator EVO']);
    expect(modelCandidates('Black Mamba').map(m => m.title)).toEqual(['BlackMamba MCG Pro', 'BlackMamba']);
    await expect(openFirmware(new Blob([new Uint8Array(2)]))).rejects.toThrow('size');
    await expect(openFirmware(new Blob([new Uint8Array(MODELS[0].size)]))).rejects.toThrow('SHA-256');
    expect(() => firmwareData({ model: MODELS[0], version: 0x220c })).toThrow('verified');
  });

  it('prioritizes explicit family names over a generic platform or a custom PID', () => {
    const suggested = (name: string, platform = 'NJoy32 NXT') =>
      modelCandidates(name, 0x0200, PACK_VERSION, platform).map(m => m.title);
    expect(suggested('Gladiator EVO + GNX')).toEqual(['Gladiator EVO']);
    expect(suggested('Gladiator NXT + GNX')).toEqual(['Gladiator NXT OTA', 'Gladiator NXT']);
    expect(suggested('GNX USB Controller')).toEqual(['GNX USB Controller Mod Start', 'GNX USB Controller']);
    expect(suggested('Gladiator-K')).toHaveLength(6);
    expect(suggested('VKBsim Black Mamba')).toEqual(['BlackMamba MCG Pro', 'BlackMamba']);
    expect(suggested('Fat Mamba')).toEqual(['MambaFat MCG Pro', 'MambaFat']);
    expect(suggested('Vintage Mamba')).toEqual(['MambaVintage MCG Pro', 'MambaVintage']);
    expect(suggested('Mamba')).toHaveLength(6);
    expect(suggested('Fat King Cobra')).toEqual(['KingCobra Fat']);
    expect(suggested('King Cobra FAT')).toEqual(['KingCobra Fat']);
    expect(suggested('King Cobra')).toEqual(['KingCobra Fat', 'KingCobra']);
    expect(suggested('Gunfighter MK.III', 'BB_Mk2')).toHaveLength(13);
    expect(suggested('Gunfighter MK.III', '')).toHaveLength(28);
  });

  it('asks for hardware details when the USB strings span different boards and rejects conflicts', () => {
    for (const version of [PACK_VERSION, DEVELOPER_VERSION]) {
      const match = (name: string, platform?: string) => firmwareMatch(name, 0x1234, version, platform);
      for (const name of ['Custom', 'Gunfighter Mk.III', 'T-Rudder', 'Gladiator', 'Mamba', 'BlackBox']) {
        expect(match(name)).toMatchObject({ conflict: false, needsGuide: true });
      }
      for (const [name, platform] of [
        ['Gladiator EVO R', 'STECS'], ['STECS', 'BlackBox Mk2'], ['BlackBox Mk.II', 'BB Mk.III'],
        ['Fat Mamba', 'Black Mamba'], ['GNX USB Controller', 'Gladiator-K'],
      ]) expect(match(name, platform)).toEqual({ candidates: [], conflict: true, needsGuide: false });
      for (const [name, platform] of [
        ['Gladiator NXT EVO', 'NJoy32 NXT'], ['Gunfighter Mk.III', 'BlackBox Mk2'],
        ['Gladiator EVO OTA', 'Gladiator EVO'], ['Gladiator NXT + GNX', 'NJoy32 NXT'], ['Fat Mamba', 'NJoy32'],
      ]) expect(match(name, platform)).toMatchObject({ conflict: false, needsGuide: false });
    }
  });

  it('covers each of the 54 guided images and requires a mount for both stick variants', () => {
    const paths = new Set<string>();
    expect(guidedModels(MODELS, -1, -1, -1)).toEqual([]);
    firmwareGuides.forEach((step, family) => {
      expect(guidedModels(MODELS, family, -1, -1)).toEqual([]);
      step.options.forEach((option, index) => {
        if (!family) expect(guidedModels(MODELS, family, index, -1)).toEqual([]);
        for (const mount of family === 0 ? mounts.keys() : [-1]) {
          const results = guidedModels(MODELS, family, index, mount);
          expect(results.length).toBeGreaterThan(0);
          if (option.titles) expect(results.map(m => m.title).sort()).toEqual(family === 0 ?
            [option.titles[mount]] : [...option.titles].sort());
          for (const model of results) {
            expect(hardwareNote(model)).toBeTruthy();
            paths.add(model.digest);
          }
        }
      });
    });
    expect(paths.size).toBe(54);
    for (const m of DEVELOPER_MODELS) {
      const fits = firmwareGuides.some((step, family) => step.options.some((_, index) =>
        mounts.some((_, mount) => guidedModels([m], family, index, mount).length === 1)));
      expect(fits, m.title).toBe(true);
    }
  });

  it('checks first page, count, page ranges and duplicates before touching hardware', () => {
    const records = rehearsalImage(300).records;
    validateRecords(records, 300);
    expect(() => validateRecords(records, 299)).toThrow(/count/);
    expect(() => validateRecords(records.subarray(0, -1), 300)).toThrow(/count/);
    records[1] = 1;
    expect(() => validateRecords(records, 300)).toThrow(/address/);
    records[1] = 0; records[273] = 2;
    expect(() => validateRecords(records, 300)).toThrow(/address/);
    records[275] = 3;
    expect(() => validateRecords(records, 300)).toThrow(/address/);
  });

  it('uses the local Delphi date and STM32 checksum for the metadata record', () => {
    const b = infoRecord(new Uint8Array(24).fill(8), new Date(1970, 0, 1, 12));
    const v = new DataView(b.buffer);
    expect(v.getFloat64(24, true)).toEqual(25569.5);
    expect(v.getUint32(32, true)).toEqual(crc32Stm32(b.slice(0, 32)));
    expect(() => infoRecord(new Uint8Array(25), new Date())).toThrow();
  });

  const path = process.env.VKB_FIRMWARE_ZIP;
  it.skipIf(!path)('verifies the signature envelope and simulates all official images without a USB device', async () => {
    const zip = Uint8Array.from(await readFile(path!));
    const choice = await openFirmware(new Blob([zip]));
    expect(choice.models).toHaveLength(54);
    for (const model of choice.models) {
      const image = await choice.select(model);
      const [, , , , start, compressed] = CATALOG[MODELS.indexOf(model)];
      const file = inflateRawSync(zip.subarray(start, start + compressed));
      const ref = await openFirmware(new Blob([Uint8Array.from(file)]));
      expect(ref.models).toEqual([model]);
      const data = firmwareData(image), direct = firmwareData(await ref.select(model));
      // The vendor also checks the container digest before transmission.
      const encoded = [...file.subarray(80, 112)].map(v => (v >> 2 & 15).toString(16)).join('');
      expect(createHash('md5').update(file.subarray(112, 192)).update(data.records).digest('hex')).toBe(encoded);
      expect(Buffer.compare(data.records, direct.records)).toBe(0);
      const io = new VirtualLoader(token), loader = new Bootloader(io);
      data.records.fill(0);
      await loader.program(await unit(), image, vi.fn());
      expect(io.restarted).toBe(true);
      expect(Buffer.compare(Buffer.concat(io.pages), direct.records)).toBe(0);
      expect(io.pages).toHaveLength(model.pages);
    }
    await expect(choice.select({ ...MODELS[0] })).rejects.toThrow(/Unknown/);
    zip[501] ^= 1;
    await expect(openFirmware(new Blob([zip]))).rejects.toThrow(/SHA-256/);
  }, 45000);
});

describe('separate development firmware', () => {
  it('identifies only known 2.22.9 variants and keeps them out of the retail ZIP picker', () => {
    expect(DEVELOPER_MODELS).toHaveLength(57);
    expect(new Set([...MODELS, ...DEVELOPER_MODELS].map(m => m.digest)).size).toBe(111);
    expect(DEVELOPER_MODELS.every(m => m.version === 0x2229 && Number.isInteger(m.pages))).toBe(true);
    expect(MODELS.every(m => m.version === PACK_VERSION)).toBe(true);
    expect(DEVELOPER_MODELS.filter(m => m.title.endsWith('Unified MD')).map(m => m.family).sort())
      .toEqual(['BlackBox MK1', 'BlackBox MK2', 'BlackBox MK3']);
    const candidates = modelCandidates('Gladiator EVO R', 0x200, DEVELOPER_VERSION);
    expect(candidates.map(m => m.title)).toEqual(['Gladiator EVO']);
    expect(candidates[0].version).toEqual(DEVELOPER_VERSION);
    expect(modelCandidates('Gladiator EVO R', 0x200, 0x2228)).toEqual([]);
  });

  const folder = process.env.VKB_FIRMWARE_NEXT;
  it.skipIf(!folder)('checks and replays every pinned developer image byte for byte', async () => {
    const files = (await readdir(folder!, { recursive: true })).filter(f => f.endsWith('.vkb'));
    const seen = new Set();
    for (const file of files) {
      const data = Uint8Array.from(await readFile(join(folder!, file)));
      const choice = await openFirmware(new Blob([data]));
      expect(choice.models).toHaveLength(1);
      const model = choice.models[0];
      expect(DEVELOPER_MODELS).toContain(model);
      expect(file.endsWith(model.file)).toBe(true);
      const image = await choice.select(model);
      expect(image.version).toEqual(0x2229);
      const io = new VirtualLoader(token), loader = new Bootloader(io);
      await loader.program(await unit(), image, () => {});
      expect(io.restarted).toBe(true);
      expect(io.pages).toHaveLength(model.pages);
      expect(Buffer.compare(Buffer.concat(io.pages), firmwareData(image).records)).toBe(0);
      seen.add(model.digest);
      data[data.length - 1] ^= 1;
      await expect(openFirmware(new Blob([data]))).rejects.toThrow(/SHA-256/);
      await expect(choice.select(MODELS[0])).rejects.toThrow();
    }
    expect(seen.size).toBe(57);
  }, 45000);
});

describe('bootloader safety and faults', () => {
  it('verifies the serial, waits for erase and checks the installed checksum before restarting', async () => {
    const io = new VirtualLoader(token, { busy: 4 }), boot = new Bootloader(io), progress = vi.fn();
    const who = await boot.inspect();
    expect(who).toBe(await unit());
    await boot.program(who, undefined, progress);
    expect(io.pages).toHaveLength(64);
    expect(io.restarted).toBe(true);
    expect(progress).toHaveBeenCalledWith(expect.stringContaining('checksum verified'));
    await expect(boot.program(who, undefined, progress)).rejects.toThrow(/Reconnect/);
    await boot.close(); expect(io.closed).toBe(true);
  });
  it.each([
    [{ identity: true }, /identity checksum/, 0],
    [{ signature: true }, /rejected/, 0],
    [{ busy: 5 }, /erasure/, 1],
    [{ rejectAt: 30 }, /Record 30/, 30],
    [{ failAt: 7 }, /disconnect/, 7],
    [{ status: true }, /status checksum/, 64],
    [{ crc: true }, /firmware checksum/, 64],
  ] as const)('never resends a failed write or resets on a fault %j', async (fault, message, count) => {
    const io = new VirtualLoader(token, fault), boot = new Bootloader(io);
    await expect(boot.program(await unit(), undefined, vi.fn())).rejects.toThrow(message);
    expect(io.pages).toHaveLength(count);
    expect(io.restarted).toBe(false);
  });
  it('checks the identity a second time and disallows concurrent sessions', async () => {
    const io = new VirtualLoader(token), boot = new Bootloader(io);
    const who = await boot.inspect();
    io.token[2] ^= 1;
    const task = boot.program(who, undefined, vi.fn());
    await expect(boot.restart(who)).rejects.toThrow(/Reconnect/);
    await expect(task).rejects.toThrow(/different/);
    expect(io.prepared).toBe(false);
    await boot.restart(await boot.inspect());
    expect(io.restarted).toBe(true);
    expect(io.pages.length).toBe(0);
  });
  it('will never send a synthetic or fabricated image to the USB transport', async () => {
    const io = { send: vi.fn(), receive: vi.fn(), close: vi.fn() };
    const loader = new Bootloader(io);
    await expect(loader.program(await unit(), undefined, vi.fn())).rejects.toThrow(/verified/);
    await expect(loader.program(await unit(), {} as FirmwareImage, vi.fn())).rejects.toThrow(/verified/);
    expect(io.send).not.toHaveBeenCalled();
  });
  it('rejects a normal joystick, a legacy loader, a wrong length or ambiguous interfaces', async () => {
    const device = (productId: number, n: number) => ({
      vendorId: 0x231d, productId, collections: [{ featureReports: [{ reportId: 89, items: [{ reportSize: 8, reportCount: n }] }] }],
    }) as HIDDevice;
    expect(isLoader(device(0x200, 272))).toBe(false);
    for (const pid of [0x911, 0x912, 0x913]) expect(isLoader(device(pid, 272))).toBe(false);
    expect(isLoader(device(0x916, 128))).toBe(false);
    expect(isLoader(device(0x915, 272))).toBe(true);
    const malformed = device(0x915, 128);
    malformed.collections[0].children = device(0x915, 272).collections;
    expect(isLoader(malformed)).toBe(false);
    malformed.collections[0].featureReports![0].items = [{ reportSize: 1, reportCount: 272 * 8 - 1 }];
    expect(isLoader(malformed)).toBe(false);
    expect(isController(device(0x0200, 272))).toBe(false);
    expect(isController(device(0x915, 272))).toBe(false);
    const peer = new VirtualLoader(token);
    const transport = Object.assign(device(0x916, 272), {
      productName: 'Test', opened: false,
      open() { this.opened = true; return Promise.resolve(); },
      close() { this.opened = false; return Promise.resolve(); },
      sendFeatureReport(id: number, b: Uint8Array) { expect(id).toBe(0x59); return peer.send(b); },
      async receiveFeatureReport() { return new DataView(Uint8Array.of(0x59, ...await peer.receive()).buffer); },
    });
    const requestDevice = vi.fn().mockResolvedValueOnce([transport, transport]).mockResolvedValue([transport]);
    vi.stubGlobal('navigator', { hid: Object.assign(new EventTarget(), { requestDevice }) });
    await expect(requestBootloader()).rejects.toThrow('single');
    const conn = await requestBootloader();
    expect(await conn?.loader.inspect()).toBe(await unit());
    transport.receiveFeatureReport = async () => new DataView(new ArrayBuffer(269));
    await expect(conn?.loader.inspect()).rejects.toThrow('size');
    await conn?.loader.close();
    expect(transport.opened).toBe(false);
  });
});
