import { NG_PAIR } from './block';
import { register } from './ports';
import { EXT_TYPES, extDeviceAt, getBits, setBits } from './schema';
import { boundedIndex, choice, computed, flag, setting } from './settings';

export const moduleSize = (b?: Uint8Array) => b?.length === NG_PAIR ? 24 : 16;
export const moduleBase = (index: number, b?: Uint8Array) =>
  (b?.length === NG_PAIR ? 0x4e : 0x330) + boundedIndex(index, 8) * moduleSize(b);
export const registerMaskAt = (b: Uint8Array) => b.length === NG_PAIR ? 0x26 : 0x20;
export const serialAt = (i: number, b?: Uint8Array) => (b?.length === NG_PAIR ? 0x46 : 0x22) + boundedIndex(i, 3);
export const SLOT_ROLES = ['None', 'Virtual', 'Normal', 'Trimmer', 'V_MaRS X', 'V_MaRS Y', 'V_MaRS'];
const ports = ['USART1', 'USART2', 'USART3', 'Virtual'];
const pollTimes = Array.from({ length: 8 }, (_, i) => (1 << i) + ' ms');

export function moduleAxisCount(index: number, data?: Uint8Array) {
  const at = moduleBase(index, data);
  return computed('Axis count', b => (b[at + 3] >> 5) | (b[at + 5] & 2) << 2, (b, n) => {
    setBits(b, at + 3, 5, 3, n & 7); setBits(b, at + 5, 1, 1, n >> 3);
  }, { max: 8, key: 'axes-' + index });
}

export function moduleSettings(index: number, data?: Uint8Array) {
  const at = moduleBase(index, data);
  return {
    connection: [
      choice('Device type', at + 2, 0, 5, EXT_TYPES),
      choice('Port', at + 3, 2, 3, ports),
      choice('Polling interval', at + 2, 5, 3, pollTimes),
      setting('Address high', at + 1, 0, 8),
      setting('Address low', at, 0, 8),
      choice('Alternate configuration', at + 3, 0, 2, ['None', '1', '2', '3']),
    ],
    resources: [
      register('First register', at + 4),
      setting('Register count', at + 4, 4, 5, { max: 16 }),
      flag('Register bindings', at + 7, 2),
      moduleAxisCount(index, data),
      setting('Encoder count', at + 5, 2, 4, { max: 9 }),
      setting('First LED', at + 6, 4, 6),
      setting('LED count', at + 5, 6, 6),
    ],
  };
}

/** XT packs bank bits below the low axis bits. V20 stores a plain
 * five-bit index and one independent inversion bit per slot. */
export function moduleSlot(index: number, slot: number, data?: Uint8Array) {
  const base = moduleBase(index, data), at = base + 8 + boundedIndex(slot, 8);
  const label = 'Slot ' + (slot + 1);
  const role = choice(label + ' role', at, 0, 3, SLOT_ROLES);
  if (data?.length === NG_PAIR) return [
    role, setting(label + ' axis', at, 3, 5, { offset: 1 }), flag('Invert input ' + (slot + 1), base + 18, slot),
  ];
  return [
    role,
    computed('Slot ' + (slot + 1) + ' axis', b => 1 + (b[at] & 24) + (b[at] >> 5),
      (b, n) => { b[at] = (b[at] & 7) | ((n - 1) & 24) | ((n - 1) << 5); },
      { key: 'binding-' + at, min: 1, max: 16 }),
  ];
}

export function serialSettings(i: number, data?: Uint8Array) {
  const at = serialAt(i, data);
  return [
    choice('USART' + (i + 1) + ' mode', at, 0, 3, ['Off', 'Master', 'Slave']),
    choice('Bus type', at, 3, 2, ['S-Bus', 'SS-Bus', 'X-Bus']),
    choice('Speed', at, 5, 3, ['125 kBps', '250 kBps', '500 kBps', '1 MBps', '19,200 Bps', '115.2 kBps']),
  ];
}

export function moduleSummary(b: Uint8Array, i: number) {
  const at = moduleBase(i, b), d = extDeviceAt(b, i, at);
  const first = (b[at + 4] & 15) || 16, count = d.registers;
  const address = b[at + 1] + '.' + b[at];
  const start = 8 * (first - 1) + 1;
  return { ...d, address, bus: ports[d.port - 1] ?? ('Port ' + d.port),
    first, count, start, end: start + 8 * count - 1, alt: b[at + 3] & 3, axes: moduleAxisCount(i, b).read(b) };
}

export function portWarnings(b: Uint8Array) {
  const issues: string[] = [];
  if ((b[serialAt(0, b)] & 7) && [2, 5, 7].includes(b[0x12] & 7)) issues.push('SPI2 output and USART1 may use the same pins.');
  if ((b[serialAt(2, b)] & 7) && (b[0x11] & 7) === 2) issues.push('SPI1 LCD mode conflicts with USART3.');
  return issues;
}

export function moduleWarnings(b: Uint8Array) {
  const issues: string[] = [];
  const modules = Array.from({ length: 8 }, (_, i) => moduleSummary(b, i)).filter(d => d.type);
  for (const d of modules) {
    const id = 'Module ' + (d.index + 1);
    if (d.end > 128) issues.push(id + ' extends past line 128.');
    if (d.firstLed + d.leds > 64) issues.push(id + ' LED range extends beyond LED 63.');
    if (d.port < 4 && !(b[serialAt(d.port - 1, b)] & 7)) issues.push(id + ' uses ' + d.bus + ', which is off.');
    for (const other of modules) {
      if (other.index >= d.index || (other.alt && d.alt && other.alt !== d.alt)) continue;
      const pair = 'Modules ' + (other.index + 1) + ' and ' + (d.index + 1);
      if (d.port < 4 && other.port === d.port && other.address === d.address)
        issues.push(pair + ' use the same address on ' + d.bus + '.');
      if (other.count && d.count && other.start <= d.end && other.end >= d.start)
        issues.push(pair + ' have overlapping button registers.');
      if (other.leds && d.leds && d.firstLed < other.firstLed + other.leds && other.firstLed < d.firstLed + d.leds)
        issues.push(pair + ' have overlapping LEDs.');
    }
  }
  return issues;
}

export function registerMask(b: Uint8Array) {
  return getBits(b, registerMaskAt(b), 0, 16);
}

export function swapModules(b: Uint8Array, i: number, j: number) {
  if (b.length === NG_PAIR) throw new Error('Keep V20 modules in their original positions.');
  const from = moduleBase(i), to = moduleBase(j), data = b.slice(from, from + 16);
  b.copyWithin(from, to, to + 16);
  b.set(data, to);
}
