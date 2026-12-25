import { blockCrcOk, firmwareWord, writeRefusal } from './core/block';
import { parseUnits, sendShort, waitForReply } from './core/commands';
import { u16 } from './core/input';
import { sleep } from './core/protocol';
import { afterRestart, backUp, exclusive, preflight, readDevice, sameConfig, type Session, type Progress, type Repick } from './session';

export type Maintenance = 'restart' | 'defaults' | 'discover';

export async function maintenance(s: Session, task: Maintenance, progress: Progress, repick?: Repick) {
  return exclusive(s, async () => {
    const { token, stick, unit } = await preflight(s);
    if (task !== 'restart') {
      progress('Saving and verifying a recovery profile…');
      await backUp(s, task === 'defaults' ? 'Before factory reset' : 'Before module discovery');
    }
    s.checked = { at: new Date(), how: 'check', ok: false };
    progress(task === 'discover' ? 'Detecting connected modules…' : 'Sending command…');
    if (task === 'discover') await sendShort(stick.transport, token, 'units', 0x10);
    else await sendShort(stick.transport, token, task);
    if (task === 'discover' && stick.transport.pace) await sleep(1800);
    const stored = await afterRestart(s, unit, progress, repick);
    if (task === 'restart' && !sameConfig(stored, s.original))
      throw new Error('The controller settings changed during restart. Use Check device to compare them.');
    s.checked = { at: new Date(), how: 'check', ok: true };
    return { stored, changed: !sameConfig(stored, s.original) };
  });
}

export type CalibrateOptions = { mask: number; device: number };
/** Keep the USB lock for the whole guided session. No other tab, game rule or write may intervene. */
export async function calibrate(s: Session, opts: CalibrateOptions, perform: () => Promise<'finish' | 'cancel'>,
  progress: Progress, repick?: Repick) {
  const { mask, device } = opts;
  if (!Number.isInteger(mask) || mask < 1 || mask > 255) throw new Error('Select at least one axis.');
  if (!Number.isInteger(device) || device < 1 || device > 8) throw new Error('Invalid controller number.');
  return exclusive(s, async () => {
    const { stick, token, unit } = await preflight(s);
    progress('Saving a recovery copy of the existing calibration…');
    await backUp(s, 'Before calibration');
    const t = stick.transport;
    s.checked = { at: new Date(), how: 'check', ok: false };
    if (mask !== 255) {
      await sendShort(t, token, 'axes', mask);
      if (t.pace) await sleep(10);
    }
    await sendShort(t, token, 'start');
    let action: 'finish' | 'cancel';
    try { action = await perform(); }
    catch (e) { await sendShort(t, token, 'cancel', device); throw e; }
    progress(action === 'finish' ? 'Completing calibration…' : 'Cancelling calibration…');
    if (action === 'finish') await sendShort(t, token, 'finish');
    else await sendShort(t, token, 'cancel', device);
    const stored = action === 'finish' ? await afterRestart(s, unit, progress, repick) :
      (await readDevice(t, unit)).block;
    const changed = !sameConfig(stored, s.original);
    if (action === 'cancel' && changed)
      throw new Error('The controller settings changed during cancellation. Compare with the backup before continuing.');
    s.checked = { at: new Date(), how: 'check', ok: true };
    return { stored, changed, action };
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
    const modern = firmwareWord(s.original) >= 0x2178;
    await sendShort(stick.transport, token, 'units', modern ? 0x20 + slot : 0x28);
    if (stick.transport.pace) await sleep(10);
    const reply = await waitForReply(stick.transport, [0x5a, 0x19], 100);
    const start = 12 + (modern ? 0 : slot * 8);
    return { slot, version: u16(reply, start), buttons: reply[start + 2], bytes: reply.slice(start, start + 8) };
  });
}

export const compareRam = (s: Session) => exclusive(s, async () => {
  const { unit } = await preflight(s);
  return (await readDevice(s.transport!, unit, 'ram')).block;
});

/** Reads through the same firmware gate and restore path as the vendor XT2 profile chooser. */
export function readSlot(s: Session, slot: number) {
  if (firmwareWord(s.original) <= 0x219e || !Number.isInteger(slot) || slot < 1 || slot > 7)
    throw new Error('This profile slot is unavailable.');
  return exclusive(s, async () => {
    const { token, stick } = await preflight(s);
    const t = stick.transport;
    try {
      s.checked = { at: new Date(), how: 'check', ok: false };
      await sendShort(t, token, 'profile', slot);
      if (t.pace) await sleep(50);
      const incoming = await stick.readBlock(token);
      const refusal = writeRefusal(s.original, incoming);
      if (refusal || !blockCrcOk(incoming)) throw new Error(refusal || 'The slot has no valid profile.');
      return incoming;
    } finally {
      await sendShort(t, token, 'profile', 0);
      if (t.pace) await sleep(50);
      const restored = await stick.readBlock(token);
      if (!blockCrcOk(restored) || !sameConfig(s.original, restored))
        throw new Error('Could not verify the active profile. Restart the device and reconnect.');
      s.checked = { at: new Date(), how: 'check', ok: true };
    }
  });
}
