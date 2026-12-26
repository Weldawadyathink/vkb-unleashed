// Bundled only for Playwright's addInitScript. Exercises the actual WebHID branch without USB access.
import { V20Peer } from './v20Peer';
import { setupReceiver, setupSource } from '../src/core/zlink';
import { emptyBank } from '../src/core/macros';
import { MockStick } from '../src/core/mock';
import { VirtualLoader } from '../src/core/virtualLoader';
import { FRAME } from '../src/core/protocol';
import { fromHex } from '../src/core/bytes';
import { withFixedCrc } from '../src/core/block';

const bus = new EventTarget();
const event = (type: string, values: object) => Object.assign(new Event(type), values);
const stick = new MockStick({ restartMs: 320, onRestart: () => {
  disconnect(normal);
  setTimeout(() => connect(normal), 340);
} });
const source = new MockStick();
source.token[0] ^= 2;
const boot = new VirtualLoader(stick.token);
let connected: Device[] = [], next: Device | undefined;
let cancelled = false, versionAfterInstall = 0, sizeAfterInstall = 0;
function reportVersion(firmware: number) {
  stick.flash.set([firmware & 255, firmware >> 8], 8);
  stick.flash = withFixedCrc(stick.flash);
}
let pair: V20Peer | undefined, features = 0, pairMask = 5;
const report = (reportId: number, reportCount: number) => ({ reportId, items: [{ reportSize: 8, reportCount }] });
const inputs = [{ reportId: 1, items: [
  { reportSize: 16, reportCount: 8, usages: Array.from({ length: 8 }, (_, i) => 0x10030 + i), logicalMinimum: 0, logicalMaximum: 4095 },
  { reportSize: 1, reportCount: 128, isRange: true, usageMinimum: 0x90001, usageMaximum: 0x90080 },
  { reportSize: 16, reportCount: 4, usages: [0x10039], logicalMinimum: 0, logicalMaximum: 7, hasNull: true },
  { reportSize: 8, reportCount: 23, isConstant: true },
] }];
const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);

class Device extends EventTarget {
  vendorId = 0x231d;
  productId: number;
  productName: string;
  opened = false;
  collections;
  peer: MockStick | VirtualLoader;
  off?: () => void;
  layerOverride?: Uint8Array;
  constructor(name: string, peer: MockStick | VirtualLoader, pid: number) {
    super(); this.peer = peer; this.productId = pid; this.productName = name;
    const app = peer instanceof MockStick;
    this.collections = [{ usagePage: 1, usage: 4, featureReports: [report(0x59, app ? FRAME : 272)],
      inputReports: app ? inputs : [], outputReports: app ? [report(88, 63)] : [] }];
  }
  async open() {
    if (!connected.includes(this)) throw new Error('Not connected.');
    this.opened = true;
    if (this.peer instanceof MockStick) this.off = this.peer.onInput((reportId, data) =>
      this.dispatchEvent(event('inputreport', { reportId, data: view(reportId === 12 && this.layerOverride || data) })));
  }
  async close() { this.off?.(); this.opened = false; }
  check(id: number, expected = 89) {
    if (!this.opened || id !== expected) throw new Error('Wrong report or device closed.');
  }
  async sendFeatureReport(id: number, bytes: Uint8Array) {
    this.check(id);
    features++;
    if (pair && this.peer === stick) return pair.send(bytes);
    await this.peer.send(bytes);
    if (this.peer === stick && bytes[0] === 165 && bytes[1] === 90 && bytes[2] === 85) {
      disconnect(normal); connect(loader);
    }
    if (this.peer === boot && boot.restarted) {
      if (sizeAfterInstall && boot.pages.length) {
        const fresh = new Uint8Array(sizeAfterInstall);
        fresh.set(stick.flash.slice(0, sizeAfterInstall));
        stick.flash = withFixedCrc(fresh);
      }
      if (versionAfterInstall && boot.pages.length) reportVersion(versionAfterInstall);
      disconnect(loader); connect(normal);
    }
  }
  async sendReport(id: number, bytes: Uint8Array) {
    this.check(id, 88);
    if (this.peer instanceof MockStick) {
      if (bytes[1] === 9) await this.peer.sendLink(bytes);
      else await this.peer.sendBus(bytes);
    }
  }
  async receiveFeatureReport(id: number) {
    this.check(id);
    const b = pair && this.peer === stick ? await pair.receive() : await this.peer.receive();
    const buffer = new Uint8Array(b.length + 5);
    buffer[2] = id; buffer.set(b, 3);
    return new DataView(buffer.buffer, 2, b.length + 1);
  }
}

const normal = new Device('Gladiator EVO R', stick, 0x0200);
const second = new Device('Gladiator EVO L', source, 0x0201);
const loader = new Device('VKB Bootloader', boot, 0x0916);
function connect(device: Device) {
  if (!connected.includes(device)) connected.push(device);
  bus.dispatchEvent(event('connect', { device }));
}
function disconnect(device: Device) {
  void device.close();
  connected = connected.filter(d => d !== device);
  bus.dispatchEvent(event('disconnect', { device }));
}
connect(normal);
Object.defineProperty(navigator, 'hid', { configurable: true, value: Object.assign(bus, {
  getDevices: async () => connected,
  requestDevice: async ({ filters }: { filters: { productId?: number; vendorId: number }[] }) => {
    if (cancelled) { cancelled = false; return []; }
    const device = next ?? connected.find(item => filters.some(f =>
      f.vendorId === item.vendorId && (!f.productId || f.productId === item.productId)));
    next = undefined;
    return device ? [device] : [];
  },
}) });
Object.assign(window, { usbTest: {
  features: () => features,
  featureBytes: (n: number) => { normal.collections[0].featureReports = [report(0x59, n)]; },
  unmarked: (box: boolean) => { normal.productId = 0x1234; normal.productName = box ? 'Gunfighter MK.III' : 'Custom panel'; },
  throttle: (pid: number) => { normal.productId = pid; normal.productName = 'STECS'; },
  v20: (single?: boolean) => {
    pairMask = single ? 1 : 5;
    pair = new V20Peer();
    pair.onActivation = slot => { stick.activeSlot = slot; stick.report(); };
    pair.onRestart = () => {
      disconnect(normal);
      setTimeout(() => connect(normal), 340);
    };
  },
  v20Status: () => ({ lamps: pair?.lamps, bankReads: pair?.bankReads, bankWrites: pair?.bankWrites, open: normal.opened, connected: connected.includes(normal), writes: stick.writes, reads: pair?.reads, selectors: pair?.selected, unitReads: pair?.inventoryReads,
    activations: pair?.activations, commands: stick.commands, restarts: pair?.restarts, calibration: pair?.calibration, sent: pair?.sentFrames, transfers: pair?.writes }),
  v20Inventory: (invalid: boolean) => {
    pair!.inventory.set([0xfe, 0xff, 0xff], 0); // prefix only
    pair!.inventory.set([2, 0x43, 0], 8);
    pair!.inventory.set([3, 3, 2], 77);
    pair!.corruptInventory = invalid;
  },
  v20GameProfile: (value: number) => {
    const stored = pair!.records.get(9216)!;
    stored[11] = 0;
    stored[419] = value;
  },
  v20Active: (slot: number) => { pair!.running = stick.activeSlot = slot; stick.report(); },
  v20Axes: () => {
    const profile = pair!.records.get(3072)!;
    pair!.records.get(0)![0x1e] = 8;
    for (let i = 0; i < 32; i++) profile[416 + i * 4] = i;
    profile.set([0x20, 1, 12, 0], 416);
    profile.set([0x21, 0xff, 12, 0], 420);
    profile.set([0x25, 42, 10, 0], 416 + 31 * 4);
  },
  v20Lights: (enabled: boolean) => {
    // Override just the layer map. Slot and physical updates still arrive on report 1.
    const data = new Uint8Array(63);
    if (enabled) {
      data[5] = 1 << 6; // virtual 47
      data[16 + 15] = 128; // logical 128
      data[32] = 1; // Boolean 1
    }
    normal.layerOverride = enabled ? data : undefined;
    normal.dispatchEvent(event('inputreport', { reportId: 12, data: view(data) }));
  },
  v20Swap: () => { pair!.unit[0]++; },
  v20Drift: () => { pair!.records.get(0)![0x15]++; },
  v20Reject: () => { pair!.status.push(0x0088a55a, 0x33dead33); },
  v20BankMismatch: () => { pair!.bankMismatch = true; },
  v20BankDrift: () => { pair!.bank[7] ^= 1; },
  v20BadReadback: () => { pair!.badReadback = true; },
  disconnect: () => disconnect(normal), reconnect: () => connect(normal),
  pairStatus: () => [source, stick].map(({ commands, slot, writes, macroWrites }) => ({ commands, slot, writes, macroWrites })),
  withoutGrip: () => { stick.flash[0x332] = 0; stick.flash = withFixedCrc(stick.flash); },
  leftGrip: () => { source.flash[0x332] = 0x49; source.flash = withFixedCrc(source.flash); },
  other: () => { connect(second); next = second; },
  busSetup: () => {
    setupSource(source.flash, second.productId, true, true);
    setupReceiver(stick.flash, { pid: second.productId, index: 2, first: 9, registers: 2, axes: 8, trim: true });
    stick.flash = withFixedCrc(stick.flash); source.flash = withFixedCrc(source.flash);
  },
  busSlot: (second: boolean) => { const peer = second ? source : stick; peer.activeSlot = 2; peer.report(); },
  busShift: (n: number) => { stick.demoShifts = n; stick.report(); },
  busState: () => ({ count: stick.busReports, data: stick.lastBus && [...stick.lastBus], shifts: source.busShifts,
    writes: source.writes + stick.writes, open: second.opened }),
  sourceDrift: () => { source.flash[0x60] ^= 1; source.flash = withFixedCrc(source.flash); },
  rightX: (value: number) => { stick.axes[0] = value; stick.report(); },
  axisBurst: (axis: number) => {
    for (const value of [0, 1, 0.5]) { stick.axes[axis] = value; stick.report(); }
  },
  slotPulse: () => { stick.activeSlot = 2; stick.report(); stick.activeSlot = 0; stick.report(); },
  tap: (line: number) => { stick.held.add(line); stick.report(); stick.held.delete(line); stick.report(); },
  trigger: (state: boolean) => { if (state) stick.held.add(10); else stick.held.delete(10); stick.report(); },
  press: (state: boolean) => { if (state) source.held.add(10); else source.held.delete(10); source.report(); },
  encoder: (up: boolean) => normal.dispatchEvent(event('inputreport', {
    reportId: 8, data: view(Uint8Array.of(0x13, +up, 2, 22, 0, up ? 0 : 255, up ? 0 : 255)),
  })),
  extendedAxes: () => {
    stick.flash.set([0x14, 0x22], 8);
    stick.flash[0x696] = 160;
    stick.flash = withFixedCrc(stick.flash);
    stick.calibrationMask = 65535;
  },
  withoutChecksum: () => { stick.flash[4] ^= 1; return [...stick.flash]; },
  format: (size: 1024 | 2048) => { stick.flash = withFixedCrc(stick.flash.slice(0, size)); },
  cancel: () => { cancelled = true; },
  lostSource: () => disconnect(second),
  onboard: (value = 0x8b) => {
    const block = stick.flash.slice(); block[0x20c + 2] = value;
    stick.slots.set(2, withFixedCrc(block));
  },
  staleSelector: () => { stick.slots.set(2, stick.flash.slice()); stick.slot = 2; },
  pendingOnSpare: () => {
    const key = Object.keys(localStorage).find(k => k.startsWith('vkb-unleashed:unchecked-write:'));
    if (!key) throw new Error('Expected an interrupted write');
    const pending = JSON.parse(localStorage.getItem(key)!);
    stick.slots.set(2, fromHex(pending.wanted));
    stick.slot = 2;
  },
  spare: () => [...stick.slots.get(2)!],
  active: () => ({ reported: stick.activeSlot, startup: stick.startupSlot, selector: stick.slot, writes: stick.writes }),
  drift: () => { stick.flash[0x60] ^= 1; stick.flash = withFixedCrc(stick.flash); },
  version: reportVersion,
  legacyBank: () => {
    stick.macros = emptyBank(true);
    stick.macros[0x3b8] = 0x5a;
    stick.macros[0x3fc] = 0x2f;
  },
  macroState: () => ({ writes: stick.macroWrites, profileWrites: stick.writes, bank: [...stick.macros] }),
  streamErrors: (enabled: boolean) => { stick.bus = enabled; },
  errorBurst: () => {
    const packet = new Uint8Array(63);
    packet.set([5, 51]); packet[17] = 64;
    normal.dispatchEvent(event('inputreport', { reportId: 8, data: view(packet) }));
    packet.set([5, 1]); packet[17] = 1;
    normal.dispatchEvent(event('inputreport', { reportId: 8, data: view(packet) }));
  },
  nextSize: (size: number) => { sizeAfterInstall = size; },
  nextVersion: (version: number) => { versionAfterInstall = version; },
  bootMode: () => { disconnect(normal); connect(loader); },
  wrongBoot: () => { boot.token[3] ^= 1; },
  state: () => ({ writes: stick.writes, commands: stick.commands, link: [...stick.linked], sourceOpen: second.opened,
    open: normal.opened, bootOpen: loader.opened, prepared: boot.prepared, pages: boot.pages.length, restarted: boot.restarted }),
} });

// Optional WebUSB descriptors. No interface claim, serial or vendor request is available here.
let stringMode = 'ok';
const reads: number[] = [];
const descriptors = {
  vendorId: 0x231d, productId: 0x0200, opened: false,
  get deviceVersionMajor() { return stick.flash[9]; },
  get deviceVersionMinor() { return stick.flash[8] >> 4; },
  get deviceVersionSubminor() { return (stick.flash[8] & 15) ^ +(stringMode === 'versionMismatch'); },
  async open() { if (stringMode === 'busy') throw new Error('Busy'); this.opened = true; },
  async close() { this.opened = false; },
  async controlTransferIn(setup: { value: number; request: number; requestType: string; recipient: string }) {
    if (!this.opened || setup.request !== 6 || setup.requestType !== 'standard' ||
      setup.recipient !== 'device' || setup.value >> 8 !== 3) throw new Error('Unexpected USB transfer');
    const n = setup.value & 255;
    reads.push(n);
    if (stringMode === 'fail') throw new Error('USB string read interrupted');
    if (!n) return { status: 'ok', data: view(Uint8Array.of(4, 3, 9, 4)) };
    let mask = pair ? pairMask : 1;
    const target = this.productId === second.productId ? source : stick;
    for (const slot of target.slots.keys()) mask |= 1 << slot;
    const values: Record<number, string> = { 7: stringMode === 'unlinked' ? 'Other' : 'T-Link', 8: 'NJoy32', 10: '*2', 12: pair ? 'V20 Test' : stick.flash.length === 4096 ? 'XT2' : stick.flash.length === 2048 ? 'XT' : 'Classic', 15: stringMode === 'multi' ? 'MD+' : 'MD-', 19: '#01' + mask.toString(16).padStart(2, '0'), 20: '00000190Cruise',
      101: 'B#10 Fire missiles', 104: 'B#57 Engine start', 105: 'Unknown', 106: 'B#128 ' + 'X'.repeat(90) };
    values[14] = 'Mk3';
    if (stringMode === 'profileNames') values[20] = '2A000190Cruise';
    if (stringMode === 'wrongFamily') values[8] = 'BlackBox MK3';
    if (stringMode === 'future') values[12] = 'XT3';
    if (stringMode === 'futurePrefix') values[12] = 'XT20';
    if (stringMode === 'empty' || !values[n]) return { status: 'stall' };
    const data = [2 + 2 * values[n].length, 3];
    for (const c of values[n]) data.push(c.charCodeAt(0), 0);
    return { status: 'ok', data: view(Uint8Array.from(data)) };
  },
};
const leftDescriptors = { ...descriptors, productId: second.productId };
Object.defineProperty(navigator, 'usb', { configurable: true, value: {
  async requestDevice({ filters }: { filters: { vendorId: number; productId: number }[] }) {
    const left = connected.includes(second) && filters[0]?.productId === second.productId;
    if (filters.length !== 1 || filters[0].vendorId !== 0x231d || (!left && filters[0].productId !== 0x200))
      throw new Error('Expected a device-specific filter.');
    if (stringMode === 'cancel') throw new DOMException('', 'NotFoundError');
    if (stringMode === 'other') return { ...descriptors, productId: 0x201 };
    return left ? leftDescriptors : descriptors;
  },
  getDevices: async () => stringMode === 'two' ? [descriptors, { ...descriptors }] :
    connected.includes(second) ? [descriptors, leftDescriptors] : [descriptors],
} });
Object.assign(window, { stringTest: {
  mode: (mode: string) => { stringMode = mode; },
  state: () => ({ reads, opened: descriptors.opened }),
} });
