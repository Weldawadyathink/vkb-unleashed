import { concat, hex } from './bytes';
import { descriptorSize, isPairFile, NG_RECORD, NG_PAIR } from './block';
import { readNgFile } from './v20File';
import type { Capability } from './metadata';
import { outputNameAt } from './outputs';
import { CMD_READ_CPUID, CMD_READ_FLASH, FRAME, Stick, sleep, type Transport } from './protocol';
import { boundedIndex, choice, computed, flag, setting } from './settings';

// Next Generation uses a global record followed by the profile for one slot.
// None of this layout passes through the single-block profile or write paths.
export const ngVirtual = (i: number) => NG_RECORD + 0x20 + boundedIndex(i, 32) * 12;
export const ngAxis = (i: number) => NG_RECORD + 0x1a0 + boundedIndex(i, 32) * 4;
export const ngCurve = (i: number) => NG_RECORD + 0x220 + boundedIndex(i, 8) * 10;
export const ngOutput = (i: number) => NG_RECORD + 0x6c0 + boundedIndex(i, 128) * 2;
export const ngContact = (i: number) => NG_RECORD + 0x800 + boundedIndex(i, 128) * 3;
export const ngLayer = (i: number) => NG_RECORD + 0x9e0 + boundedIndex(i, 160) * 3;
export const ngAdvanced = flag('Advanced mapping', NG_RECORD + 12, 0);

export function checkPair(data: Uint8Array) {
  if (data.length !== NG_PAIR) throw new Error('A raw V20 pair must contain two 3,072-byte records.');
  // In a .cfg the first word becomes the file checksum. A valid checksum
  // must not make a blank controller record look populated or distinct.
  const global = data.subarray(4, NG_RECORD), profile = data.subarray(NG_RECORD + 4);
  if ([global, profile].some(record => record.every(v => v === record[0])))
    throw new Error('An empty record cannot identify a V20 configuration.');
  if (global.every((v, i) => v === profile[i])) throw new Error('Both records are identical. The selected slot could not be verified.');
  return data;
}

export type NgPair = { name: string; data: Uint8Array; header?: Uint8Array };

export async function openPair(file: File): Promise<NgPair> {
  if (!isPairFile(file))
    throw new Error('Choose a raw 6,144-byte V20 .bin or a 6,208-byte V20 .cfg file.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length !== file.size) throw new Error('Incomplete V20 file.');
  const { data, header } = bytes.length === NG_PAIR ? { data: bytes, header: undefined } : readNgFile(bytes);
  return { name: file.name, data: checkPair(data), header };
}

export function ngSlots(info: Capability) {
  if (descriptorSize(info.generation) !== NG_RECORD)
    throw new Error('The USB generation does not identify a V20 device. Check USB format on the home screen.');
  // In the absence of a slot inventory, read only the primary profile.
  return Array.from({ length: 8 }, (_, i) => i).filter(n => ((info.slots ?? 1) & (1 << n)) !== 0);
}

function selector(slot: number) {
  const frame = new Uint8Array(FRAME);
  frame.set([0xa5, 0x5a, 0x17, slot]);
  return frame;
}

/** VKBDevCfg 0.93.89, btnReadParamClick. Only the transfer selector changes.
 * Slot 0 must be restored even after a bad second transfer. No flash write. */
export async function readPair(transport: Transport, info: Capability, slot: number, progress: (message: string) => void) {
  if (!ngSlots(info).includes(slot)) throw new Error('Choose an occupied V20 profile slot.');
  const stick = new Stick(transport);
  progress('Checking the controller…');
  await stick.longRead(CMD_READ_CPUID, 0x78);
  if (transport.pace) await sleep(800);
  try {
    await transport.send(selector(slot));
    if (transport.pace) await sleep(50);
    progress('Reading controller settings…');
    const global = await stick.longRead(CMD_READ_FLASH, NG_RECORD, 0);
    progress('Reading profile ' + slot + '…');
    const profile = await stick.longRead(CMD_READ_FLASH, NG_RECORD, (slot + 1) * NG_RECORD);
    return checkPair(concat(global, profile));
  } finally {
    if (slot) {
      try {
        await transport.send(selector(0));
        if (transport.pace) await sleep(50);
      } catch {
        throw new Error('Could not restore the primary transfer selector. Restart the controller before continuing.');
      }
    }
  }
}

const percent = { max: 25, scale: 0.1 };

export const ngBinding = (index: number) => setting('Bound axis', ngAxis(index), 0, 5, { offset: 1 });

export function ngAxisFields(index: number) {
  const at = ngAxis(index);
  return [
    flag('Enable axis', at, 5), flag('Centred', at + 1, 0), flag('Invert output', at + 1, 7),
    ngBinding(index),
    setting('Resolution (bits)', at + 2, 0, 4, { min: 8, max: 15 }),
    setting('HID usage index', at + 1, 1, 6, { max: 31 }),
    setting('Anti-deadzone (%)', at + 3, 0, 8, percent),
  ];
}

export function ngVirtualFields(data: Uint8Array, index: number) {
  const at = ngVirtual(index);
  // The same byte holds either a low deadzone or a zero-based axis. Set
  // a valid starting value when changing its interpretation, as one edit.
  const circular = flag('Circular deadzone', at + 5, 6);
  const paired = setting('Paired axis', at + 3, 0, 8, { offset: 1, max: 32 });
  return [
    flag('Invert input', at, 2), flag('Pulse filter', at, 7),
    setting('Filter grade', at + 1, 5, 3), setting('Filter threshold', at + 2, 0, 8),
    setting('H-filter', at, 4, 3), flag('Response curve', at + 1, 3),
    setting('Curve number', at + 1, 0, 3, { offset: 1 }),
    computed(circular.label, circular.read, (b, enabled) => {
      if (circular.read(b) === enabled) return;
      circular.write(b, enabled);
      b[at + 3] = enabled ? index ^ 1 : 0;
    }, { toggle: true, hint: 'Switching pairs adjacent axes or resets the low deadzone to 0%.' }),
    circular.read(data) ? computed(paired.label, paired.read, (b, number) => {
      if (number === index + 1) throw new Error('Choose a different axis for a circular deadzone.');
      paired.write(b, number);
    }, { key: paired.key, min: 1, max: 32 }) :
      setting('Low deadzone (%)', at + 3, 0, 8, percent),
    setting('High deadzone (%)', at + 4, 0, 8, percent),
    choice('Trimmer', at + 6, 5, 2, ['Disabled', 'Trim +', 'Trim −', 'Input']),
    setting('Trimmer source', at + 8, 0, 5),
    choice('Trimmer mode', at + 6, 7, 1, ['Standard', 'Modified']),
    choice('Axis mode', at + 5, 0, 1, ['Absolute', 'Relative']),
    setting('Relative multiplier', at + 7, 4, 4, { offset: 1 }),
    choice('Relative response', at + 5, 4, 1, ['Linear', 'Square']),
    flag('Forced limit', at + 5, 7), flag('External device axis', at + 1, 4),
  ];
}

export function ngLine(data: Uint8Array, line: number) {
  const at = ngOutput(line), contact = ngContact(line), layer = ngLayer(line);
  return { name: outputNameAt(data, at, 'Auto · ' + (line + 1)), contact: hex(data.subarray(contact, contact + 3)),
    layer: hex(data.subarray(layer, layer + 3)), output: hex(data.subarray(at, at + 2)) };
}

export function ngDifferences(data: Uint8Array, baseline: Uint8Array) {
  if (data.length !== NG_PAIR || baseline.length !== NG_PAIR) throw new Error('Expected two complete V20 pairs.');
  const changed: number[] = [];
  for (let i = 0; i < NG_PAIR; i++) if (data[i] !== baseline[i]) changed.push(i);
  return changed;
}
