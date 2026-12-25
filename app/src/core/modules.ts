import { EXT_TYPES, extDevice, getBits, setBits } from './schema';
import { boundedIndex, choice, computed, flag, setting, type Setting } from './settings';
import { extRegisters } from './wiring';

export const moduleBase = (index: number) => 0x330 + boundedIndex(index, 8) * 16;
export const SLOT_ROLES = ['None', 'Virtual', 'Normal', 'Trimmer', 'V_MaRS X', 'V_MaRS Y', 'V_MaRS'];
const ports = ['USART1', 'USART2', 'USART3', 'Virtual'];
const pollTimes = Array.from({ length: 8 }, (_, i) => (1 << i) + ' ms');

function register(label: string, at: number) {
  return computed(label, b => (b[at] & 15) || 16, (b, n) => setBits(b, at, 0, 4, n & 15),
    { min: 1, max: 16, key: 'reg-' + at });
}

export function moduleAxisCount(index: number) {
  const at = moduleBase(index);
  return computed('Axis count', b => (b[at + 3] >> 5) | (b[at + 5] & 2) << 2, (b, n) => {
    setBits(b, at + 3, 5, 3, n & 7); setBits(b, at + 5, 1, 1, n >> 3);
  }, { max: 8, key: 'axes-' + index });
}

export function moduleSettings(index: number) {
  const at = moduleBase(index);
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
      moduleAxisCount(index),
      setting('Encoder count', at + 5, 2, 4, { max: 9 }),
      setting('First LED', at + 6, 4, 6),
      setting('LED count', at + 5, 6, 6),
    ],
  };
}

/** The slot packs axis bank bits below the three low bits of the axis number. */
export function moduleSlot(index: number, slot: number) {
  const at = moduleBase(index) + 8 + boundedIndex(slot, 8);
  return [
    choice('Slot ' + (slot + 1) + ' role', at, 0, 3, SLOT_ROLES),
    computed('Slot ' + (slot + 1) + ' axis', b => 1 + (b[at] & 24) + (b[at] >> 5),
      (b, n) => { b[at] = (b[at] & 7) | ((n - 1) & 24) | ((n - 1) << 5); },
      { key: 'binding-' + at, min: 1, max: 16 }),
  ];
}

export function serialSettings(i: number) {
  const at = 0x22 + boundedIndex(i, 3);
  return [
    choice('USART' + (i + 1) + ' mode', at, 0, 3, ['Off', 'Master', 'Slave']),
    choice('Bus type', at, 3, 2, ['S-Bus', 'SS-Bus', 'X-Bus']),
    choice('Speed', at, 5, 3, ['125 kBps', '250 kBps', '500 kBps', '1 MBps', '19,200 Bps', '115.2 kBps']),
  ];
}

export const spiSettings = [
  choice('SPI1 mode', 0x11, 0, 3, ['Off', 'S-But', 'LCD']),
  setting('SPI1 registers', 0x11, 3, 5, { max: 16 }),
  flag('Invert SPI1 data', 0x13, 6),
  choice('SPI2 mode', 0x12, 0, 3, { 0: 'Off', 1: 'S-But', 2: 'S-LED', 5: 'AD5415', 7: 'XmaS LEDs' }),
  setting('SPI2 registers / LEDs', 0x12, 3, 5, { offset: 1 }),
  flag('Invert SPI2 data', 0x13, 7),
];

export const matrixSettings = [
  setting('Matrix rows', 0x17, 2, 3, { max: 5 }), setting('Matrix columns', 0x17, 5, 3, { offset: 1 }),
  register('Basic virtual register', 0x18),
];
export const systemAddress: Setting[] = [
  setting('Controller address high', 0x32d, 0, 8),
  setting('Controller address low', 0x32c, 0, 8),
];

export function moduleSummary(b: Uint8Array, i: number) {
  const d = extDevice(b, i), at = moduleBase(i);
  const { first, count } = extRegisters(b, i);
  const address = b[at + 1] + '.' + b[at];
  const start = 8 * (first - 1) + 1;
  return { ...d, address, bus: ports[d.port - 1] ?? ('Port ' + d.port),
    first, count, start, end: start + 8 * count - 1, alt: b[at + 3] & 3, axes: moduleAxisCount(i).read(b) };
}

export function portWarnings(b: Uint8Array) {
  const issues: string[] = [];
  if ((b[0x22] & 7) && [2, 5, 7].includes(b[0x12] & 7)) issues.push('SPI2 output and USART1 may use the same pins.');
  if ((b[0x24] & 7) && (b[0x11] & 7) === 2) issues.push('SPI1 LCD mode conflicts with USART3.');
  return issues;
}

export function moduleWarnings(b: Uint8Array) {
  const issues: string[] = [];
  const modules = Array.from({ length: 8 }, (_, i) => moduleSummary(b, i)).filter(d => d.type);
  for (const d of modules) {
    const id = 'Module ' + (d.index + 1);
    if (d.end > 128) issues.push(id + ' extends past line 128.');
    if (d.firstLed + d.leds > 64) issues.push(id + ' LED range extends beyond LED 63.');
    if (d.port < 4 && !(b[0x21 + d.port] & 7)) issues.push(id + ' uses ' + d.bus + ', which is off.');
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
  return getBits(b, 0x20, 0, 16);
}

export function swapModules(b: Uint8Array, i: number, j: number) {
  const from = moduleBase(i), to = moduleBase(j), data = b.slice(from, from + 16);
  b.copyWithin(from, to, to + 16);
  b.set(data, to);
}
