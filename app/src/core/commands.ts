import { rc4 } from './bytes';
import { BLOCK_SIZE, firmwareWord } from './block';
import { FRAME, receiveFrame, sleep, type Transport } from './protocol';
import { u16 } from './input';

// V0.93.89 TMainForm::ShortCMD, see docs/COMMANDS.md. Names constrain what the UI can send.
const commands = {
  restart: 0x00, defaults: 0x01, start: 0x02, finish: 0x03, cancel: 0x04,
  sensorLevels: 0x11, sections: 0x14, axes: 0x15, statistics: 0x16, profile: 0x17, units: 0x19,
  enterBoot: 0x3b, confirmBoot: 0x55,
} as const;
export type Short = keyof typeof commands;
export function shortFrame(token: Uint8Array, name: Short, arg = 0) {
  if (!Object.hasOwn(commands, name) || !Number.isInteger(arg) || arg < 0 || arg > 255)
    throw new Error('Invalid controller command.');
  const valid = name === 'axes' || name === 'sections' ? arg > 0 && arg < 255 :
    name === 'defaults' ? arg < 255 :
    name === 'statistics' ? arg === 5 :
    name === 'cancel' ? arg >= 1 && arg <= 8 :
    name === 'profile' ? arg <= 7 || (arg >= 0x50 && arg <= 0x57) || (arg >= 0xa0 && arg <= 0xa7) :
    name === 'units' ? arg === 0 || arg === 0x10 || arg === 0x30 || (arg >= 0x20 && arg <= 0x28) : arg === 0;
  if (!valid) throw new Error('Invalid parameter for ' + name + '.');
  return controllerFrame(token, 0x5a, commands[name], arg);
}

/** VKBDevCfg 0.94.52 PartialCalibr uses a 16-bit selection for XT2 starting at 2.21.4.
 * The all-sensors case always skips the selection command. */
export const calibrationAxes = (b: Uint8Array) => b.length === BLOCK_SIZE && firmwareWord(b) >= 0x2214 ? 16 : 8;
export const allSensors = (b: Uint8Array) => (1 << calibrationAxes(b)) - 1;
export function calibrationSelection(block: Uint8Array, token: Uint8Array, mask: number) {
  const full = allSensors(block);
  if (!Number.isInteger(mask) || mask < 1 || mask > full) throw new Error('Select at least one available axis.');
  if (mask === full) return;
  if (full === 255) return shortFrame(token, 'axes', mask);
  return controllerFrame(token, commands.axes, mask & 255, mask >>> 8);
}

function controllerFrame(token: Uint8Array, prefix: number, low: number, high: number) {
  if (token.length !== 16) throw new Error('Missing controller identity.');
  // The offsets in the vendor buffer include the report ID, which WebHID supplies separately.
  const frame = new Uint8Array(FRAME);
  frame.set([0xa5, prefix, low, high]);
  frame.set(token, 0x58 - 1);
  frame.set(rc4(frame.subarray(4, 124), frame.subarray(0, 4)), 4);
  return frame;
}

export const sendShort = (t: Transport, token: Uint8Array, action: Short, arg = 0) =>
  t.send(shortFrame(token, action, arg));

/** The recorded mask 01 returned 5A A5 FE 00. Require the complement, including on other masks,
 * so a generic status left over from the previous transfer cannot confirm a different selection. */
export async function requestSections(t: Transport, token: Uint8Array, mask: number) {
  await sendShort(t, token, 'sections', mask);
  for (let i = 0; i < 5; i++) {
    if (t.pace) await sleep(10);
    const ack = await receiveFrame(t);
    if (ack[0] === 0x5a && ack[1] === 0xa5 && ack[2] === (mask ^ 255) && ack[3] === 0) return;
  }
  throw new Error('No matching section acknowledgement. No profile was written. Restart and reconnect before writing.');
}

export async function waitForReply(t: Transport, prefix: number[], delay = 10, attempts: 3 | 5 = 3) {
  for (let i = 0; i < attempts; i++) {
    if (t.pace) await sleep(delay);
    const reply = await receiveFrame(t);
    if (prefix.every((v, j) => reply[j] === v)) return reply;
  }
  throw new Error('No matching acknowledgement. The firmware may not support this command.');
}

export interface Unit {
  index: number; type: number; axes: number; buttons: number; encoders: number; raw: Uint8Array;
}
export const unitTypes = ['None', 'Generic', 'Potentiometer + 3 buttons', 'Encoder + 3 buttons',
  '8-way switch + 3 buttons', 'Button', 'Toggle', 'LED', '7-segment display'];
/** Get UNITS copies 72 bytes at payload offset 8. These triples are separate
 * from the eight-byte records in V20 controller settings (TForm27::UnitSync). */
export function parseUnits(bytes: Uint8Array): Unit[] {
  if (bytes.length !== 0x50) throw new Error('Incomplete unit list.');
  return Array.from({ length: 24 }, (_, index) => {
    const at = 8 + index * 3;
    const raw = bytes.slice(at, at + 3);
    return { index, type: raw[0] & 0x3f, axes: (u16(raw, 1) >> 6) & 7, buttons: raw[1] & 15, encoders: (raw[2] >> 1) & 3, raw };
  }).filter(x => x.type);
}

export interface HidReportSummary { group: number; usage: number; kind: 'input' | 'output' | 'feature'; id: number; bytes: number; items: number }
export function reportSummary(collections: HIDCollectionInfo[]) {
  const summary: HidReportSummary[] = [];
  const walk = (c: HIDCollectionInfo) => {
    for (const kind of ['input', 'output', 'feature'] as const) {
      const infos = c[kind === 'input' ? 'inputReports' : kind === 'output' ? 'outputReports' : 'featureReports'];
      for (const r of infos ?? []) {
        const bits = r.items?.reduce((n, v) => n + (v.reportSize ?? 0) * (v.reportCount ?? 0), 0) ?? 0;
        summary.push({ group: c.usagePage ?? 0, usage: c.usage ?? 0, kind, id: r.reportId ?? 0,
          bytes: Math.ceil(bits / 8), items: r.items?.length ?? 0 });
      }
    }
    c.children?.forEach(walk);
  };
  collections.forEach(walk);
  return summary;
}
