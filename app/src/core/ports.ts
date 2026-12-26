import { NG_PAIR } from './block';
import { setBits } from './schema';
import { choice, computed, flag, setting } from './settings';

export function register(label: string, at: number) {
  return computed(label, b => (b[at] & 15) || 16, (b, n) => setBits(b, at, 0, 4, n & 15),
    { min: 1, max: 16, key: 'reg-' + at });
}

function ledChain(b: Uint8Array) {
  const mode = b[0x12] & 7;
  return mode === 2 || mode === 7;
}

// The extra bit is only part of a Classic/XT count in either LED mode.
// Read the mode from each buffer separately when comparing or undoing.
function spiCount(block: Uint8Array) {
  const label = 'SPI2 registers / LEDs';
  if (block.length === NG_PAIR) return setting(label, 0x12, 3, 6,
    { hint: 'V20 stores a direct count from 0 to 63.' });
  return computed(label, b => 1 + (b[0x12] >> 3) + (ledChain(b) && (b[0x10] & 64) ? 32 : 0), (b, n) => {
    const leds = ledChain(b);
    if (!leds && n > 32) throw new RangeError('Select an LED mode for a chain longer than 32.');
    setBits(b, 0x12, 3, 5, (n - 1) & 31);
    if (leds) setBits(b, 0x10, 6, 1, (n - 1) >> 5);
  }, { min: 1, max: ledChain(block) ? 64 : 32, key: 'spi2-count' });
}

export function spiSettings(b: Uint8Array) {
  return [
    choice('SPI1 mode', 0x11, 0, 3, ['Off', 'S-But', 'LCD']),
    setting('SPI1 registers', 0x11, 3, 5, { max: 16 }),
    flag('Invert SPI1 data', 0x13, 6),
    choice('SPI2 mode', 0x12, 0, 3, { 0: 'Off', 1: 'S-But', 2: 'S-LED', 5: 'AD5415', 7: 'XmaS LEDs' }),
    spiCount(b),
    flag('Invert SPI2 data', 0x13, 7),
  ];
}

export function chainSettings(ng: boolean) {
  const at = ng ? 0xe : 0x10, bit = ng ? 4 : 3;
  return [
    choice('Reset pulse', at, bit, 1, ['300 µs', '50 µs']),
    setting('Chain timing', at, bit + 1, 1),
    choice('Channel sequence', at, bit + 2, 1, ['GBR', 'RGB']),
  ];
}

export const matrixSettings = [
  setting('Matrix rows', 0x17, 2, 3, { max: 5 }), setting('Matrix columns', 0x17, 5, 3, { offset: 1 }),
  register('Basic virtual register', 0x18),
];

const controllerAddress = (at: number) => [
  setting('Controller address high', at + 1, 0, 8),
  setting('Controller address low', at, 0, 8),
];
export const systemAddress = controllerAddress(0x32c);
export const ngSystemAddress = controllerAddress(0x20);
