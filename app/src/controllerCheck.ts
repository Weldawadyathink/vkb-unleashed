import { version } from '../package.json';
import { activeRestriction } from './core/activeSlot';
import { cfgDecrypt, cfgEncrypt, firmwareText, formatFirmware, formatName, NG_PAIR, typeId } from './core/block';
import { reportSummary } from './core/commands';
import { legacyMacroProfile, macroSupport, sameBank } from './core/macros';
import type { Capability } from './core/metadata';
import type { NgInspection, NgRead } from './core/v20Usb';
import { readNgFile, writeNgFile } from './core/v20File';
import { sleep, type Transport } from './core/protocol';
import { WebHidTransport } from './core/webhid';
import { readMacroBank } from './macroTransfer';
import { exclusive, preflight, readDevice, sameConfig, type Progress, type Session } from './session';

export const checkNames = {
  flash: 'Identity and stored settings',
  repeat: 'Second independent read',
  profile: 'Profile file round trip',
  ram: 'Live memory comparison',
  macros: 'Two macro bank reads',
  inventory: 'Two unit inventory reads',
};
export const checkAdvice = {
  active: 'Check the active profile in Diagnostics. Use slot 0 for this test.',
  pending: 'Save your draft, restart the controller and reconnect before trying again.',
  identity: 'Reconnect the original controller and check the selected interface.',
  changed: 'Settings changed. Use Check device to review them before editing further.',
  checksum: 'Check the USB format and cable, then retry. Keep your previous backup.',
  format: 'Check the USB format and the size of a known working profile.',
  unanswered: 'Check the connection, close other controller tools and reconnect.',
  unsupported: 'This firmware uses an earlier macro layout.',
  mismatch: 'The two copies differ. Keep your previous backup and check again.',
  records: 'The stored V20 records changed. Save any draft separately and read the controller again.',
  inventory: 'The unit inventory changed. Check the modules and reconnect before continuing.',
  selector: 'The transfer selector could not be restored. Restart the controller before continuing.',
  primary: 'Read slot 0 and check that it is active before testing the shared bank.',
  revision: 'USB details changed. Reconnect the controller and check the firmware and profile list.',
  transfer: 'Could not complete the read. Check USB access and reconnect.',
};
type Fault = keyof typeof checkAdvice;
type Step = keyof typeof checkNames;
type Observation = { id: number; count: number; minBytes: number; maxBytes: number };
type Outcome = { step: Step; status: 'pass' | 'different' | 'failed' | 'skipped'; ms: number; retries?: number; fault?: Fault };
export type ControllerReport = Awaited<ReturnType<typeof checkController>> | Awaited<ReturnType<typeof checkV20>>;

function observe(t: Transport) {
  const inputs = new Map<number, Observation>();
  const off = t.onInput?.((id, data) => {
    if (!Number.isInteger(id) || id < 0 || id > 255 || !data.length || data.length > 1024) return;
    const entry = inputs.get(id);
    if (!entry) inputs.set(id, { id, count: 1, minBytes: data.length, maxBytes: data.length });
    else {
      entry.count++;
      entry.minBytes = Math.min(entry.minBytes, data.length);
      entry.maxBytes = Math.max(entry.maxBytes, data.length);
    }
  });
  return { inputs, off };
}

// Browser errors can contain USB strings, filenames or other identifying information.
// Keep these local. The serialized result has no free-form fields.
function failure(session: Session, error: unknown): Fault {
  if (activeRestriction(session.transport)) return 'active';
  if (session.slotPending || session.maskPending || session.calibrationPending) return 'pending';
  const message = error instanceof Error ? error.message : '';
  if (/different physical|identify this controller/.test(message)) return 'identity';
  if (/configuration changed/.test(message)) return 'changed';
  if (/checksum|CRC-16/.test(message)) return 'checksum';
  if (/did not answer|stopped answering/.test(message)) return 'unanswered';
  if (/generation|profile size|macro bank marker|HID frame/.test(message)) return 'format';
  return 'transfer';
}

export function checkController(session: Session, options: { ram: boolean; macros: boolean }, progress: Progress) {
  return exclusive(session, async () => {
    const t = session.transport!;
    const original = session.original;
    const started = performance.now();
    const { inputs, off } = observe(t);
    const results: Outcome[] = [];
    const steps: Step[] = ['flash', 'repeat', 'profile'];
    if (options.ram) steps.push('ram');
    if (options.macros) steps.push('macros');
    let last: Awaited<ReturnType<typeof readDevice>> | undefined;
    let stopped = false;
    try {
      for (const step of steps) {
        if (stopped) { results.push({ step, status: 'skipped', ms: 0 }); continue; }
        progress(checkNames[step] + '…');
        const start = performance.now();
        const row: Outcome = { step, status: 'pass', ms: 0 };
        try {
          if (session.maskPending || session.slotPending || session.calibrationPending) row.fault = 'pending';
          else if (activeRestriction(t)) row.fault = 'active';
          else if (step === 'flash' || step === 'repeat') {
            const read = await preflight(session);
            row.retries = read.stick.retries;
            if (last && !last.block.every((b, i) => read.block[i] === b)) row.fault = 'mismatch';
            last = read;
          } else if (step === 'profile') {
            const copy = cfgDecrypt(cfgEncrypt(last!.block));
            if (!copy.every((b, i) => b === last!.block[i])) row.fault = 'mismatch';
          } else if (step === 'ram') {
            const live = await readDevice(t, last!.unit, { size: original.length, target: 'ram' });
            row.retries = live.stick.retries;
            if (!sameConfig(live.block, original)) row.status = 'different';
            last = live;
          } else if (!macroSupport(original)) {
            row.fault = 'unsupported';
            row.status = 'skipped';
          } else {
            const { stick, token } = last!;
            const retries = stick.retries;
            const first = await readMacroBank(stick, token, legacyMacroProfile(original));
            if (activeRestriction(t)) row.fault = 'active';
            else if (!sameBank(first, await readMacroBank(stick, token, legacyMacroProfile(original)))) row.fault = 'mismatch';
            row.retries = stick.retries - retries;
          }
          if (activeRestriction(t)) row.fault = 'active';
        } catch (error) {
          row.fault = failure(session, error);
        }
        if (row.fault && row.fault !== 'unsupported') { row.status = 'failed'; stopped = true; }
        row.ms = Math.round(performance.now() - start);
        results.push(row);
      }
      if (!stopped && off && !inputs.size) {
        progress('Listening for input reports. Move a control…');
        await sleep(500);
      }
    } finally { off?.(); }
    return report(t, original, session.productId, session.source === 'demo', started, inputs, results);
  });
}

function report(t: Transport, original: Uint8Array, productId: number | undefined, demo: boolean, started: number,
  inputs: Map<number, Observation>, results: Outcome[]) {
  return {
    schema: 'vkb-unleashed.check.v1', version, environment: typeof window !== 'undefined' && window.unleashed ? 'desktop' : 'web',
    source: demo ? 'simulation' : 'usb', productId, hardwareType: typeId(original), firmware: firmwareText(original),
    format: original.length === NG_PAIR ? 'V20' : formatName(original.length), bytes: original.length,
    descriptors: t instanceof WebHidTransport ? reportSummary(t.device.collections) : [],
    durationMs: Math.round(performance.now() - started), results,
    inputs: [...inputs.values()].sort((a, b) => a.id - b.id),
  };
}

function ngFailure(error: unknown): Fault {
  const message = error instanceof Error ? error.message : '';
  if (/restore the primary transfer selector/.test(message)) return 'selector';
  if (/different controller\.|unit identifier/.test(message)) return 'identity';
  if (/USB details|revision|generation/.test(message)) return 'revision';
  if (/unit inventory changed/.test(message)) return 'inventory';
  if (/changed|different controller settings/.test(message)) return 'records';
  if (/slot 0|active|running slot|single-device|timing format/i.test(message)) return 'primary';
  if (/checksum|CRC-16/.test(message)) return 'checksum';
  if (/empty record|identical|macro bank marker|HID frame|record size/.test(message)) return 'format';
  if (/differed|mismatch/.test(message)) return 'mismatch';
  if (/answer|timed out/.test(message)) return 'unanswered';
  return 'transfer';
}

/** Run under the USB lock after reading current descriptors. Discard
 * every record after its in-memory file check, including unsuccessful reads. */
export async function checkV20(read: NgRead, t: Transport & { productId: number }, info: Capability,
  options: NgInspection, progress: Progress) {
  const original = read.original;
  const started = performance.now();
  const { inputs, off } = observe(t);
  const steps: Step[] = ['flash', 'repeat'];
  if (options.inventory) steps.push('inventory');
  if (options.macros) steps.push('macros');
  steps.push('profile');
  const results: Outcome[] = [];
  let start = started;
  const pass = (step: Step, retries?: number) => {
    const now = performance.now();
    results.push({ step, status: 'pass', ms: Math.round(now - start), retries });
    start = now;
  };
  try {
    const copies = await read.inspectRecords(t, info, options, progress, pass);
    progress('Checking the V20 profile files in memory…');
    for (const { data } of copies) {
      const copy = readNgFile(writeNgFile(data)).data;
      // File checksums occupy the first four bytes of the controller record.
      if (!data.subarray(4).every((v, i) => v === copy[i + 4])) throw new Error('V20 file mismatch.');
    }
    pass('profile');
  } catch (error) {
    results.push({ step: steps[results.length], status: 'failed', ms: Math.round(performance.now() - start), fault: ngFailure(error) });
    for (const step of steps.slice(results.length)) results.push({ step, status: 'skipped', ms: 0 });
  } finally {
    try {
      if (off && !inputs.size && results.at(-1)?.status === 'pass') {
        progress('Listening for input reports. Move a control…');
        await sleep(500);
      }
    } finally { off?.(); }
  }
  return {
    ...report(t, original, t.productId, false, started, inputs, results),
    usbFirmware: formatFirmware(info.version), slot: read.slot, slotsRequested: options.all ? read.slots.length : 1,
  };
}
