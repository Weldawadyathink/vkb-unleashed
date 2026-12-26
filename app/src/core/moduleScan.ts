import { FRAME } from './protocol';
import { EXT_TYPES } from './schema';

export function nxtModuleScan(name: string, platform = '') {
  return /\b(?:GNX|NXT)\b|gladiator.*(?:EVO|Omni|NXT)/i.test((name + ' ' + platform).replaceAll('_', ' '));
}

export interface FoundModule {
  slot: number;
  name: string;
  type: number;
  address: string;
  sub?: number;
  high: number;
  low: number;
}

// Find & Show uses just the first three bytes of each 16-byte record.
// The report ends four bytes before the end of the eighth record.
// VKBDevCfg 0.94.52 moves the high bit of the address into the type.
function readSlot(data: Uint8Array, at: number, slot: number): FoundModule | undefined {
  const low = data[at], high = data[at + 1];
  const type = (data[at + 2] & 31) | ((high & 128) >>> 2);
  if (!type) return;
  const sub = type >= 13 && type <= 17 ? 1 + (low & 3) : undefined;
  return { slot, type, high, low, sub, address: (high & 127) + '.' + (sub ? low & 252 : low),
    name: EXT_TYPES[type] ?? ('Type ' + type) };
}

export function parseModuleScan(reply: Uint8Array) {
  if (reply.length !== FRAME || reply[0] !== 0x5a || reply[1] !== 0x19)
    throw new Error('Invalid NXT module report.');
  const found: FoundModule[] = [];
  for (let i = 0; i < 8; i++) {
    const row = readSlot(reply, 4 + i * 16, i + 1);
    if (row) found.push(row);
  }
  return found;
}

/** Match by address and type. The positions of detected and configured modules can differ. */
export function storedMatches(block: Uint8Array, module: FoundModule) {
  const matches: number[] = [];
  for (let i = 0; i < 8; i++) {
    const row = readSlot(block, 0x330 + i * 16, i + 1);
    if (row && row.type === module.type && row.high === module.high && row.low === module.low)
      matches.push(row.slot);
  }
  return matches;
}
