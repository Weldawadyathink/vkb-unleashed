import { firmwareWord } from './core/block';
import { allSensors, calibrationSelection, parseUnits, sendShort, waitForReply } from './core/commands';
import { nxtModuleScan, parseModuleScan } from './core/moduleScan';
import { errorLevel, u16 } from './core/input';
import { scgConfiguration, scgModule } from './core/scg';
import { receiveFrame, sleep } from './core/protocol';
import { stecsInserts, stecsLayout } from './core/stecs';
import { knownSlots, prepareRecovery } from './recovery';
import { afterRestart, backUp, exclusive, preflight, readDevice, sameConfig, verifyPrimary, type Session, type Progress, type Repick } from './session';

export type Maintenance = 'restart' | 'defaults' | 'discover' | 'scan';

export async function maintenance(s: Session, task: Maintenance, progress: Progress, repick?: Repick, reset?: { slots: number }) {
  if (task === 'scan' && !nxtModuleScan(s.name, s.capability?.platform))
    throw new Error('Find and show is available on NXT module controllers.');
  const mask = reset?.slots ?? 0;
  if (reset !== undefined) {
    const occupied = knownSlots(s);
    if (task !== 'defaults' || !Number.isInteger(mask) || mask < 1 || mask > 254 ||
      occupied === undefined || (mask & ~occupied))
      throw new Error('Select at least one populated profile from a verified XT2 inventory.');
  }
  return exclusive(s, async () => {
    const controller = await preflight(s);
    const { token, stick, unit } = controller;
    if (task === 'defaults') {
      await prepareRecovery(s, controller, 'Before factory reset', progress);
    } else if (task === 'discover' || task === 'scan') {
      progress('Saving and verifying a recovery profile…');
      await verifyPrimary(s, controller);
      await backUp(s, 'Before module discovery');
    }
    s.checked = { at: new Date(), how: 'check', ok: false };
    progress(task === 'discover' || task === 'scan' ? 'Detecting connected modules…' : 'Sending command…');
    controller.assertCurrent();
    let found: ReturnType<typeof parseModuleScan> | undefined;
    if (task === 'scan') {
      await sendShort(stick.transport, token, 'units', 0x30);
      if (stick.transport.pace) await sleep(600);
      found = parseModuleScan(await waitForReply(stick.transport, [0x5a, 0x19], 100, 5));
      // The vendor restarts the unit after receiving a matching scan reply.
      await sendShort(stick.transport, token, 'restart');
    } else if (task === 'discover') await sendShort(stick.transport, token, 'units', 0x10);
    else await sendShort(stick.transport, token, task, mask);
    if (task === 'discover' && stick.transport.pace) await sleep(1800);
    const stored = await afterRestart(s, unit, progress, repick);
    if ((task === 'restart' || task === 'scan') && !sameConfig(stored, s.original))
      throw new Error('The controller settings changed during restart. Use Check device to compare them.');
    if (reset && !(mask & 1) && !sameConfig(stored, s.original))
      throw new Error('Primary settings changed while resetting an alternate. Compare against the recovery backup.');
    s.checked = { at: new Date(), how: 'check', ok: true };
    return { stored, changed: !sameConfig(stored, s.original), found };
  });
}

export type CalibrationAction = 'finish' | 'cancel' | 'interrupted';
export type CalibrateOptions = { mask: number; device: number };
/** Keep the USB lock for the whole guided session. No other tab, game rule or write may intervene. */
export async function calibrate(s: Session, opts: CalibrateOptions, perform: () => Promise<CalibrationAction>,
  progress: Progress, repick?: Repick) {
  const { mask, device } = opts;
  if (!Number.isInteger(mask) || mask < 1 || mask > allSensors(s.original)) throw new Error('Select at least one axis.');
  if (!Number.isInteger(device) || device < 1 || device > 8) throw new Error('Invalid controller number.');
  return exclusive(s, async () => {
    const controller = await preflight(s);
    const { stick, token, unit, assertCurrent } = controller;
    progress('Saving a recovery copy of the existing calibration…');
    await verifyPrimary(s, controller);
    await backUp(s, 'Before calibration');
    assertCurrent();
    const t = stick.transport;
    s.checked = { at: new Date(), how: 'check', ok: false };
    const selection = calibrationSelection(s.original, token, mask);
    s.calibrationPending = true;
    if (selection) {
      await t.send(selection);
      if (t.pace) await sleep(30);
    }
    assertCurrent();
    await sendShort(t, token, 'start');
    let action: CalibrationAction;
    try { action = await perform(); }
    catch (e) {
      await sendShort(t, token, 'cancel', device);
      const { block } = await readDevice(t, unit, { size: s.original.length });
      if (sameConfig(block, s.original)) s.calibrationPending = false;
      throw e;
    }
    // A lost handle may already refer to a restarted device. Leave the
    // session blocked and never send a second command to that handle.
    if (action === 'interrupted') throw new Error('USB disconnected during calibration. Power cycle the controller and reopen the workspace. Check against your backup before continuing.');
    progress(action === 'finish' ? 'Completing calibration…' : 'Cancelling calibration…');
    assertCurrent();
    if (action === 'finish') await sendShort(t, token, 'finish');
    else await sendShort(t, token, 'cancel', device);
    const stored = action === 'finish' ? await afterRestart(s, unit, progress, repick) :
      (await readDevice(t, unit, { size: s.original.length })).block;
    const changed = !sameConfig(stored, s.original);
    if (action === 'cancel' && changed)
      throw new Error('The controller settings changed during cancellation. Compare with the backup before continuing.');
    s.calibrationPending = false;
    s.checked = { at: new Date(), how: 'check', ok: true };
    return { stored, changed, action };
  });
}

/** Timer8Timer takes a single sample. Require all three status bytes before displaying data. */
export function readSensorLevels(s: Session) {
  return exclusive(s, async () => {
    const { token, stick } = await preflight(s);
    await sendShort(stick.transport, token, 'sensorLevels');
    if (stick.transport.pace) await sleep(16);
    const reply = await receiveFrame(stick.transport);
    if (reply[0] !== 0x5a || reply[1] !== 0xa5 || reply[2] !== 0x88)
      throw new Error('No matching sensor reply. Try Request statistics if your firmware supports streaming.');
    return Array.from(reply.subarray(3, 11), errorLevel);
  });
}

export function enableStatistics(s: Session) {
  return exclusive(s, async () => {
    const { token, stick } = await preflight(s);
    await sendShort(stick.transport, token, 'statistics', 5);
    await waitForReply(stick.transport, [0x5a, 0xa5, 0x16, 5]);
  });
}

export function getUnits(s: Session) {
  return exclusive(s, async () => {
    const { token, stick } = await preflight(s);
    await sendShort(stick.transport, token, 'units');
    if (stick.transport.pace) await sleep(50);
    return parseUnits(await stick.longRead(0x19, 0x50));
  });
}

export function inspectModule(s: Session, slot: number) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= 8) throw new Error('Invalid module slot.');
  return exclusive(s, async () => {
    const { token, stick } = await preflight(s);
    const grip = scgModule(s.original, slot);
    if (s.layout?.scg?.[slot]) s.layout = { ...s.layout, scg: { ...s.layout.scg, [slot]: undefined } };
    const modern = firmwareWord(s.original) >= 0x2178;
    await sendShort(stick.transport, token, 'units', modern ? 0x20 + slot : 0x28);
    if (stick.transport.pace) await sleep(10);
    const reply = await waitForReply(stick.transport, [0x5a, 0x19], 100);
    const start = 12 + (modern ? 0 : slot * 8);
    const throttle = slot === 1 && stecsLayout(s.productId)?.handle === 'standard';
    const version = u16(reply, start);
    const bytes = reply.slice(start, start + (throttle && version > 0x1265 ? 9 : 8));
    const scg = grip ? scgConfiguration(grip, bytes) : undefined;
    if (scg) s.layout = { ...s.layout, scg: { ...s.layout?.scg, [slot]: scg } };
    if (throttle && !scg) {
      s.layout = { ...s.layout, inserts: undefined };
      if (modern || version <= 0x1265) s.layout.inserts = stecsInserts(bytes);
    }
    return { slot, version, buttons: scg?.family === 'SCG-M' ? undefined : reply[start + 2], bytes, scg };
  });
}

export const compareRam = (s: Session) => exclusive(s, async () => {
  const { unit } = await preflight(s);
  return (await readDevice(s.transport!, unit, { target: 'ram', size: s.original.length })).block;
});

export { readSlot } from './slots';
