import { descriptorSize, firmwareWord, NG_RECORD } from './block';
import { concat, hex } from './bytes';
import { waitForSlot } from './activeSlot';
import { reportedSlot } from './input';
import { parseUnits, sendShort, type Unit } from './commands';
import { ledFrame, type Lamp } from './lighting';
import { bankForWrite, BANK_SIZE, macroProblems, macroSupport, sameBank, validateBank } from './macros';
import type { Capability } from './metadata';
import { CMD_READ_CPUID, CMD_READ_FLASH, CMD_WRITE_FLASH, FRAME, longWriteFrames, receiveFrame, sleep,
  STATUS_OK, Stick, WRITE_STATUS, type Transport } from './protocol';
import { stecsLayout } from './stecs';
import { moduleSummary } from './modules';
import { checkPair } from './v20';
import { ngWritePlan } from './v20Areas';

export function ngSlots(info: Capability) {
  if (descriptorSize(info.generation) !== NG_RECORD)
    throw new Error('The USB generation does not identify a V20 device. Check USB format on the home screen.');
  // In the absence of a slot inventory, read only the primary profile.
  return Array.from({ length: 8 }, (_, i) => i).filter(n => ((info.slots ?? 1) & (1 << n)) !== 0);
}

function command(code: 0 | 2 | 3 | 4 | 0x17 | 0x19, argument = 0) {
  const frame = new Uint8Array(FRAME);
  frame.set([0xa5, 0x5a, code, argument]);
  return frame;
}

type Progress = (message: string) => void;
type CalibrationDevice = { productId: number; name: string };
export type CalibrationChoice = 'finish' | 'cancel' | 'interrupted';
export type SavedPair = { slot: number; data: Uint8Array };
export type NgActivation = { slot: number; mode: 'temporary' | 'active'; from: number };
export type NgMacroBackup = (copy: Uint8Array, unit: string) => Promise<void>;
export type NgInspection = { all: boolean; macros: boolean; inventory: boolean };
export type NgReadStep = 'flash' | 'repeat' | 'macros' | 'inventory';
export type NgBackup = (copies: SavedPair[]) => Promise<void>;
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => b[i] === v);
const address = (slot: number) => NG_RECORD * (1 + slot);

// Keep only an opaque comparison value in memory. No identifier is exported
// with a file or saved to the library. A missing identifier permits reads only.
async function identify(stick: Stick) {
  const reply = await stick.longRead(CMD_READ_CPUID, 0x78);
  if (stick.transport.pace) await sleep(800);
  return reply.slice(0x58, 0x64);
}

async function select(t: Transport, slot: number) {
  await t.send(command(0x17, slot));
  if (t.pace) await sleep(50);
}

async function restore(t: Transport, slot: number) {
  if (!slot) return;
  try { await select(t, 0); }
  catch { throw new Error('Could not restore the primary transfer selector. Restart the controller before continuing.'); }
}

async function records(stick: Stick, slot: number, progress: Progress) {
  progress('Reading controller settings…');
  const global = await stick.longRead(CMD_READ_FLASH, NG_RECORD, 0);
  progress('Reading profile ' + slot + '…');
  const profile = await stick.longRead(CMD_READ_FLASH, NG_RECORD, address(slot));
  return checkPair(concat(global, profile));
}

async function readSlot(stick: Stick, slot: number, progress: Progress) {
  try {
    await select(stick.transport, slot);
    return await records(stick, slot, progress);
  } finally { await restore(stick.transport, slot); }
}

/** Get_UNITS_CFG is a plain short request followed by the checksummed
 * 80-byte unit list. It does not run the separate find/auto-config commands. */
async function readUnits(stick: Stick) {
  await stick.transport.send(command(0x19));
  if (stick.transport.pace) await sleep(50);
  return parseUnits(await stick.longRead(0x19, 80));
}

// In V20 mode the macro commands carry the plain, separate 1,024-byte
// bank. The generation must be established by a full settings read first.
async function macroBank(stick: Stick) {
  return validateBank(await stick.longRead(6, BANK_SIZE), false);
}

function readiness(info: Capability, unit: Uint8Array) {
  if (!/^V20(?:$|[ ._-])/i.test(info.generation) || !Number.isInteger(info.version) || info.version < 0x1988 || info.version >= 0x3000)
    return 'This USB generation or firmware revision is unconfirmed.';
  if (info.slots === undefined) return 'The controller supplied no slot inventory.';
  if (info.multiDevice) return 'Writing to a multi-device controller is unsupported.';
  if (unit.every(x => x === unit[0])) return 'The controller did not return a usable unit identifier.';
  return '';
}

function sameDevice(before: Capability, now: Capability) {
  const keys = ['generation', 'version', 'platform', 'slots', 'available', 'multi', 'multiDevice'] as const;
  return keys.every(key => before[key] === now[key]) && before.profiles.every((p, i) => p === now.profiles[i] && before.profileIds[i] === now.profileIds[i]);
}

async function checkStatus(t: Transport, global: boolean) {
  if (t.pace) await sleep(global ? 60 : 20);
  const frame = await receiveFrame(t);
  const code = new DataView(frame.buffer, frame.byteOffset, frame.length).getUint32(0, true);
  if (code !== STATUS_OK) throw new Error((global ? 'Controller' : 'Profile') + ' status · ' +
    (WRITE_STATUS[code] ?? 'unknown 0x' + code.toString(16).padStart(8, '0')) + '.');
}

/** Created only by a live read. The private baseline remains independent of the draft.
 * A write attempt consumes this read as soon as the first write frame may have left. */
export class NgRead {
  readonly #baseline: Uint8Array;
  readonly #unit: Uint8Array;
  readonly #info: Capability;
  readonly refusal: string;
  #busy = false;
  #sent = false;
  #restartSent = false;
  #running?: number;
  #uncertain = false;
  #expected?: SavedPair[];
  #macros?: Uint8Array;
  #calibration?: 'pending' | 'finished';
  get calibration() { return this.#calibration; }
  get canRestart() { return !this.writeRefusal && !this.#calibration && !this.#restartSent && (!this.#sent || !!this.#expected); }
  get canCompare() { return !!this.#expected; }
  get #revisionIssue() {
    return this.refusal || (firmwareWord(this.#baseline) !== this.#info.version
      ? 'The stored revision differs from USB firmware. Check for a pending upgrade or reset before writing.' : '');
  }
  get running() { return this.#uncertain ? undefined : this.#running; }
  /** A passive report can invalidate an earlier check. It can never
   * confirm a slot for switching or clear an uncertain command outcome. */
  observeRunning(t: Transport) {
    return t.onInput?.((id, data) => {
      if (id !== 1 || this.#sent || this.#busy) return;
      const slot = reportedSlot(data);
      if (slot !== undefined && slot !== (this.#running ?? 0)) this.#uncertain = true;
    });
  }

  get switchRefusal() {
    return this.#revisionIssue || (this.#info.multiDevice !== false ? 'Single-device mode was not confirmed.' :
      !this.slots.includes(0) || this.slots.length < 2 ? 'Switching needs a primary profile and at least one alternate.' :
      this.#sent ? 'Read the controller again before switching.' : '');
  }
  get lightRefusal() {
    return this.#revisionIssue || (this.#sent || this.#restartSent ? 'Read the controller again to test the lights.' : '');
  }

  /** The runtime LED report addresses the unit directly. It never selects a
   * transfer slot, writes either record or authorizes a later operation. */
  async testLights(t: Transport, current: Capability, lights: readonly Lamp[], progress: Progress) {
    this.#checkDevice(current);
    if (this.lightRefusal) throw new Error(this.lightRefusal);
    const frame = ledFrame(lights, this.#info.version);
    this.#busy = true;
    try {
      progress('Confirming the original controller…');
      await this.#confirmUnit(new Stick(t));
      progress('Sending temporary light test…');
      await t.send(frame);
    } finally { this.#busy = false; }
  }

  get writeRefusal() {
    return this.#revisionIssue || (this.#uncertain ? this.slots.length > 1 ? 'Running profile unconfirmed. Check the active slot before continuing.' :
      'The running slot differs from USB inventory. Read the controller again.' :
      this.#running ? 'Slot ' + this.#running + ' is active. Return to slot 0 before changing controller settings.' : '');
  }
  profileName(slot: number) { return this.#info.profiles[slot] || (slot ? 'Stored' : 'Primary'); }
  get attempted() { return this.#sent; }
  get original() { return this.#baseline.slice(); }
  get slots() { return ngSlots(this.#info); }

  /** Use a separate local namespace for game rules. Keep the raw USB value
   * in memory only, independent of the slot and of later profile edits. */
  async gameKey() {
    if (this.switchRefusal) throw new Error(this.switchRefusal);
    const tag = concat(new TextEncoder().encode('VKB Unleashed V20 games 1'), this.#unit);
    return 'v20:' + hex(new Uint8Array(await crypto.subtle.digest('SHA-256', tag.slice())), '');
  }

  // A per-copy checksum ties a local backup to its contents, controller,
  // firmware and slot. Do not persist the raw unit ID or a global device key.
  async localMark(data: Uint8Array, slot = this.slot) {
    if (this.refusal || !this.slots.includes(slot)) return undefined;
    const fw = this.#info.version;
    const bytes = concat(new TextEncoder().encode('VKB Unleashed V20 copy 1'), this.#unit,
      Uint8Array.of(fw & 255, fw >> 8, slot), checkPair(data));
    return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice())), '');
  }

  private constructor(readonly slot: number, info: Capability, unit: Uint8Array, data: Uint8Array,
    readonly inventory?: readonly Unit[]) {
    this.#info = { ...info, profiles: [...info.profiles], profileIds: [...info.profileIds] };
    this.#unit = unit;
    this.#baseline = data;
    this.refusal = readiness(info, unit);
  }

  static async read(t: Transport, info: Capability, slot: number, progress: Progress, withUnits = false) {
    if (!ngSlots(info).includes(slot)) throw new Error('Choose an occupied V20 profile slot.');
    const stick = new Stick(t);
    progress('Checking the controller…');
    const unit = await identify(stick);
    const data = await readSlot(stick, slot, progress);
    if (!withUnits) return new NgRead(slot, info, unit, data);
    progress('Reading unit inventory…');
    try { return new NgRead(slot, info, unit, data, await readUnits(stick)); }
    catch (e) {
      const reason = e instanceof Error ? e.message : 'No inventory received.';
      throw new Error('Unit inventory failed. Try reading again with the optional inventory off. ' + reason);
    }
  }

  #checkDevice(current: Capability, afterWrite = false) {
    if (this.refusal) throw new Error(this.refusal);
    if (this.#busy || (this.#sent && !afterWrite)) throw new Error('Read the controller again before another write or backup.');
    if (!sameDevice(this.#info, current) || !ngSlots(current).includes(this.slot))
      throw new Error('USB details or stored profiles have changed. Read the controller again.');
  }

  async #confirmUnit(stick: Stick) {
    if (!same(this.#unit, await identify(stick))) throw new Error('This is a different controller. Read it again.');
  }

  #unchanged(data: Uint8Array) {
    if (!same(this.#baseline, data)) throw new Error('The controller settings or profile changed. Read both records again.');
  }

  async #capture(stick: Stick, all: boolean, progress: Progress) {
    progress('Confirming the original controller…');
    await this.#confirmUnit(stick);
    const copies: SavedPair[] = [];
    const others = all ? this.slots.filter(slot => slot !== this.slot) : [];
    for (const slot of [this.slot, ...others]) {
      const data = await readSlot(stick, slot, progress);
      if (slot === this.slot) this.#unchanged(data);
      else if (!same(data.subarray(0, NG_RECORD), this.#baseline.subarray(0, NG_RECORD)))
        throw new Error('Slots returned different controller settings. Read the controller again.');
      copies.push({ slot, data });
    }
    return copies.sort((a, b) => a.slot - b.slot);
  }

  async #recheck(stick: Stick, copies: SavedPair[], progress: Progress, includeSelected: boolean) {
    await this.#confirmUnit(stick);
    for (const { slot, data } of copies) {
      if (!includeSelected && slot === this.slot) continue;
      const actual = await readSlot(stick, slot, text => progress('Verifying slot ' + slot + ' · ' + text));
      if (!same(data, actual)) throw new Error('The records for slot ' + slot + ' changed. Read the controller again.');
    }
  }

  async #reported(t: Transport, expected?: number) {
    this.#uncertain = true;
    const slot = await waitForSlot(t, expected);
    if (!this.slots.includes(slot)) throw new Error('The running slot is missing from the USB inventory. Read the controller again.');
    this.#running = slot;
    this.#uncertain = false;
    return slot;
  }

  async #requirePrimary(t: Transport, progress: Progress) {
    if (this.#info.slots === 1) return;
    progress('Checking the running slot. Move a control if needed…');
    if (await this.#reported(t)) throw new Error(this.writeRefusal);
  }

  /** VKB-Link uses the normal identity-checked short command for activation.
   * A bare V20 0x17 selector only chooses which stored record to transfer.
   * Keep confirmation separate from the draft's slot and from write state. */
  async runningProfile(t: Transport, current: Capability, progress: Progress, request?: NgActivation,
    automatic?: { reviewed: SavedPair & { primary: Uint8Array }; stillWanted: () => Promise<boolean> }) {
    this.#checkDevice(current);
    if (request && this.switchRefusal) throw new Error(this.switchRefusal);
    const action = request && { ...request };
    if (action) {
      if (automatic && action.mode !== 'temporary') throw new Error('Automatic activation requires an on-the-fly switch.');
      if (!this.slots.includes(action.slot)) throw new Error('Choose an occupied profile.');
      if (action.mode !== 'temporary' && action.mode !== 'active') throw new Error('Unknown switching mode.');
      if (this.running === undefined || this.running !== action.from) throw new Error('Check the active slot before switching.');
    }
    this.#busy = true;
    try {
      const stick = new Stick(t);
      progress('Confirming the original controller…');
      await this.#confirmUnit(stick);
      progress('Checking the running slot. Move a control if needed…');
      const before = await this.#reported(t);
      if (!action) return before;
      const { slot, mode, from } = action;
      if (before !== from) throw new Error('The active profile changed. Review the selection again.');
      if (slot === before && mode === 'temporary') return before;
      if (automatic) {
        // The inventory and hardware ID can stay the same after an external
        // edit. Recheck the exact pair(s) approved for this rule under the
        // same USB lock as activation, including shared controller settings.
        const { reviewed } = automatic;
        if (reviewed.slot !== slot || !same(reviewed.primary, await readSlot(stick, 0, progress)) ||
            slot !== 0 && !same(reviewed.data, await readSlot(stick, slot, progress)))
          throw new Error('Slot ' + slot + ' or the primary changed. Review the game rule again. No switch was sent.');
      }
      const token = await stick.readToken();
      if (t.pace) await sleep(1000);
      if (await this.#reported(t) !== before) throw new Error('The active profile changed. No switch was sent.');
      if (automatic) {
        // The final process lookup is asynchronous. Watch for a controller
        // button choosing a different profile during that last check.
        const off = t.onInput?.((id, data) => {
          const current = id === 1 ? reportedSlot(data) : undefined;
          if (current !== undefined && current !== before) this.#uncertain = true;
        });
        try {
          if (!await automatic.stillWanted()) throw new Error('The game changed before the slot command. No switch was sent.');
          if (this.#uncertain) throw new Error('The active profile changed. No switch was sent.');
        } finally { off?.(); }
      }
      progress('Waiting for live confirmation of slot ' + slot + '…');
      this.#uncertain = true;
      await sendShort(t, token, 'profile', (mode === 'temporary' ? 0x50 : 0xa0) | slot);
      return await this.#reported(t, slot);
    } finally { this.#busy = false; }
  }

  /** Diagnostics never prime the macro editor, update restore marks or
   * retain copies. A callback only sees counters from completed reads. */
  async inspectRecords(t: Transport, current: Capability, options: NgInspection, progress: Progress,
    complete: (step: NgReadStep, retries: number) => void) {
    this.#checkDevice(current);
    const { all, macros, inventory } = options;
    if (macros && this.macroRefusal) throw new Error(this.macroRefusal);
    this.#busy = true;
    try {
      const stick = new Stick(t);
      let previous = 0;
      const pass = (step: NgReadStep) => {
        complete(step, stick.retries - previous);
        previous = stick.retries;
      };
      const copies = await this.#capture(stick, all, progress);
      pass('flash');
      await this.#recheck(stick, copies, progress, true);
      pass('repeat');
      if (inventory) {
        progress('Comparing unit inventories…');
        const first = await readUnits(stick);
        const second = await readUnits(stick);
        const matches = (other: readonly Unit[]) => other.length === first.length &&
          first.every((u, i) => u.index === other[i].index && same(u.raw, other[i].raw));
        if (!matches(second) || this.inventory && !matches(this.inventory))
          throw new Error('The reported unit inventory changed.');
        await this.#confirmUnit(stick);
        pass('inventory');
      }
      if (macros) {
        await this.#requirePrimary(t, progress);
        progress('Comparing the shared macro bank twice…');
        if (!sameBank(await macroBank(stick), await macroBank(stick)))
          throw new Error('The two macro reads differed.');
        await this.#confirmUnit(stick);
        await this.#requirePrimary(t, progress);
        pass('macros');
      }
      return copies;
    } finally { this.#busy = false; }
  }

  /** Take a stable snapshot without changing the draft, writing to storage
   * on the controller, or consuming the device read needed for editing. */
  async backupAll(t: Transport, current: Capability, progress: Progress, purpose: 'archive' | 'games' = 'archive') {
    return (await this.#snapshot(t, current, progress, purpose)).copies;
  }

  /** Backing up the shared bank never establishes a write baseline. */
  async backupWithMacros(t: Transport, current: Capability, progress: Progress) {
    const { copies, macros } = await this.#snapshot(t, current, progress, 'macros');
    if (!macros) throw new Error('The shared macro bank is missing.');
    return { copies, macros, unit: await this.#macroKey() };
  }

  async #snapshot(t: Transport, current: Capability, progress: Progress, purpose: 'archive' | 'games' | 'macros') {
    this.#checkDevice(current);
    if (purpose === 'games' && this.switchRefusal) throw new Error(this.switchRefusal);
    if (purpose === 'macros' && this.macroRefusal) throw new Error(this.macroRefusal);
    this.#busy = true;
    try {
      const stick = new Stick(t);
      if (purpose !== 'archive') await this.#requirePrimary(t, progress);
      const copies = await this.#capture(stick, true, progress);
      let macros: Uint8Array | undefined;
      if (purpose === 'macros') {
        progress('Reading the shared V20 macro bank…');
        macros = await macroBank(stick);
      }
      await this.#recheck(stick, copies, progress, true);
      if (macros) {
        progress('Verifying the shared V20 macro bank…');
        if (!sameBank(macros, await macroBank(stick)))
          throw new Error('The two macro reads differed. Repeat the backup.');
        await this.#confirmUnit(stick);
      }
      if (purpose !== 'archive') await this.#requirePrimary(t, progress);
      return { copies, macros };
    } finally { this.#busy = false; }
  }

  async #macroKey() {
    const tag = concat(new TextEncoder().encode('VKB Unleashed V20 macros 1'), this.#unit);
    return 'v20:' + hex(new Uint8Array(await crypto.subtle.digest('SHA-256', tag.slice())), '');
  }

  get macroRefusal() {
    return this.writeRefusal || (this.#sent ? 'Read the controller again before transferring macros.' :
      this.#info.multiDevice !== false ? 'Macro transfers need confirmed single-device mode.' :
      this.slot !== 0 ? 'Read slot 0 first to manage the shared macro bank.' :
      !macroSupport(this.#baseline) ? 'This firmware uses an earlier macro timing format.' : '');
  }

  async readMacros(t: Transport, current: Capability, progress: Progress) {
    this.#checkDevice(current);
    if (this.macroRefusal) throw new Error(this.macroRefusal);
    this.#busy = true;
    this.#macros = undefined;
    try {
      const stick = new Stick(t);
      await this.#requirePrimary(t, progress);
      await this.#capture(stick, false, progress);
      progress('Reading the V20 macro bank…');
      const first = await macroBank(stick);
      progress('Verifying the controller and the macro bank…');
      await this.#confirmUnit(stick);
      if (!sameBank(first, await macroBank(stick)))
        throw new Error('The two macro reads differed. Read the bank again.');
      await this.#requirePrimary(t, progress);
      this.#macros = first.slice();
      return first;
    } finally { this.#busy = false; }
  }

  /** The macro bank is shared by the controller. Confirm every occupied
   * profile and the previous bank again after committing the backup. */
  async writeMacros(t: Transport, current: Capability, before: Uint8Array, draft: Uint8Array,
    backup: NgMacroBackup, progress: Progress) {
    this.#checkDevice(current);
    if (this.macroRefusal) throw new Error(this.macroRefusal);
    const expected = this.#macros;
    if (!expected || !sameBank(expected, before)) throw new Error('Read this controller’s macro bank before writing.');
    const { payload: next } = bankForWrite(expected, draft);
    if (sameBank(expected, next)) throw new Error('No macro changes to write.');
    const { errors } = macroProblems(next, this.#baseline);
    if (errors.length) throw new Error(errors[0]);
    this.#busy = true;
    try {
      const stick = new Stick(t);
      const verify = async () => {
        progress('Checking the previous macro bank…');
        if (!sameBank(expected, await macroBank(stick))) {
          this.#macros = undefined;
          throw new Error('Macros changed on this controller. Read the bank again.');
        }
      };
      await this.#requirePrimary(t, progress);
      const copies = await this.#capture(stick, true, progress);
      await verify();
      progress('Saving and checking the local macro backup…');
      await backup(expected.slice(), await this.#macroKey());
      await this.#recheck(stick, copies, progress, true);
      await verify();
      await this.#requirePrimary(t, progress);
      progress('Writing the shared V20 macro bank…');
      const frames = longWriteFrames(7, 0, next);
      this.#sent = true;
      this.#macros = undefined;
      for (const frame of frames) {
        await t.send(frame);
        await sleep(t.pace);
      }
      progress('Verifying all 1,024 bytes on the original controller…');
      if (t.pace) await sleep(150);
      const actual = await macroBank(stick);
      if (!sameBank(actual, next)) throw new Error('The macro bank read back differently.');
      await this.#confirmUnit(stick);
      await this.#requirePrimary(t, progress);
      this.#macros = actual.slice();
      this.#sent = false;
      return actual;
    } catch (e) {
      if (!this.#sent) throw e;
      throw new Error('Unverified macro write. Reconnect and read the controller before continuing. ' +
        (e instanceof Error ? e.message : ''));
    } finally { this.#busy = false; }
  }

  calibrationRefusal({ productId, name }: CalibrationDevice) {
    if (this.writeRefusal) return this.writeRefusal;
    if (!Number.isInteger(productId) || productId < 1 || productId > 0xffff)
      return 'Could not identify the V20 model for calibration.';
    if (stecsLayout(productId) || /stecs/i.test(name + ' ' + this.#info.platform) ||
      Array.from({ length: 8 }, (_, i) => moduleSummary(this.#baseline, i)).some(m => m.type >= 19 && m.type <= 22))
      return 'This throttle needs a separate calibration wizard.';
    if (this.#info.multiDevice !== false || this.#info.slots !== 1 || this.#info.available !== 1 || this.slot !== 0)
      return 'Full calibration requires single-device mode and only the primary profile in USB inventory.';
    return '';
  }

  /** The V20 partial-selection branch is skipped. Full calibration has no
   * axis mask. Keep the same live transport for both commands and use the
   * high byte of string 19 (one on the supported setup) to cancel. */
  async calibrate(t: Transport & CalibrationDevice & { connected: boolean }, current: Capability, backup: NgBackup,
    perform: () => Promise<CalibrationChoice>, progress: Progress) {
    this.#checkDevice(current);
    const reason = this.calibrationRefusal(t);
    if (reason) throw new Error(reason);
    this.#busy = true;
    try {
      const stick = new Stick(t);
      const copies = await this.#capture(stick, true, progress);
      progress('Saving the original settings…');
      await backup(copies.map(({ slot, data }) => ({ slot, data: data.slice() })));
      await this.#recheck(stick, copies, progress, true);
      progress('Starting full calibration…');
      if (!t.connected) throw new Error('The controller disconnected before calibration.');
      this.#expected = copies;
      this.#calibration = 'pending';
      this.#sent = true;
      await t.send(command(2));
      if (!t.connected) throw new Error('The controller disconnected while starting.');
      const action = await perform();
      if (!t.connected || (action !== 'finish' && action !== 'cancel'))
        throw new Error('Calibration was interrupted.');
      if (action === 'finish') {
        progress('Asking the controller to store its calibration…');
        await t.send(command(3));
        this.#calibration = 'finished';
      } else {
        progress('Cancelling and checking the original records…');
        await t.send(command(4, 1));
        if (t.pace) await sleep(60);
        await this.#recheck(stick, copies, progress, true);
        this.#calibration = undefined;
        this.#expected = undefined;
        this.#sent = false;
      }
      return action;
    } finally { this.#busy = false; }
  }

  /** Restart is a separate, explicit action. A fully acknowledged write
   * may restart once. A failed transfer must never be followed by a command. */
  async restart(t: Transport, current: Capability, progress: Progress) {
    this.#checkDevice(current, true);
    if (!this.canRestart) throw new Error(this.writeRefusal || 'Read the controller again before restarting.');
    this.#busy = true;
    try {
      const expected = this.#expected ?? [{ slot: this.slot, data: this.#baseline }];
      progress('Checking the controller before restart…');
      await this.#recheck(new Stick(t), expected, progress, true);
      await this.#requirePrimary(t, progress);
      progress('Restarting the controller…');
      this.#expected = expected;
      this.#sent = this.#restartSent = true;
      await t.send(command(0));
    } finally { this.#busy = false; }
  }

  /** Compare the device that returned after a disconnect against an immutable
   * snapshot. A shared write can also affect slots other than the edited one. */
  async compareRestart(t: Transport, current: Capability, progress: Progress) {
    this.#checkDevice(current, true);
    if (!this.#expected) throw new Error('There is no completed V20 transfer to check.');
    this.#busy = true;
    try {
      const stick = new Stick(t);
      progress('Checking the returning controller…');
      await this.#confirmUnit(stick);
      const copies: SavedPair[] = [];
      const comparisons = [];
      for (const { slot, data } of this.#expected) {
        const actual = await readSlot(stick, slot, progress);
        if (copies.length && !same(copies[0].data.subarray(0, NG_RECORD), actual.subarray(0, NG_RECORD)))
          throw new Error('The shared controller record changed between slots. Read the controller again.');
        copies.push({ slot, data: actual });
        comparisons.push({ slot, expected: data.slice(), actual: actual.slice(), match: same(data, actual) });
      }
      await this.#recheck(stick, copies, progress, true);
      const selected = copies.find(pair => pair.slot === this.slot)!;
      const read = new NgRead(this.slot, current, this.#unit, selected.data);
      return { read, comparisons };
    } finally { this.#busy = false; }
  }

  async write(t: Transport, current: Capability, draft: Uint8Array, backup: NgBackup, progress: Progress) {
    this.#checkDevice(current);
    if (this.writeRefusal) throw new Error(this.writeRefusal);
    const target = draft.slice();
    const plan = ngWritePlan(this.#baseline, target);
    const stick = new Stick(t);
    this.#busy = true;
    try {
      const copies = await this.#capture(stick, !!plan.global, progress);
      progress('Saving original V20 records…');
      await backup(copies.map(({ slot, data }) => ({ slot, data: data.slice() })));

      // Local storage may take time. Revalidate after its transaction completes,
      // then keep this selector until the readback has finished.
      progress('Checking again before writing…');
      await this.#recheck(stick, copies, progress, false);
      let sending = false;
      try {
        await select(t, this.slot);
        this.#unchanged(await records(stick, this.slot, progress));
        const transfer = async (global: boolean) => {
          await this.#requirePrimary(t, progress);
          const at = global ? 0 : NG_RECORD;
          const frames = longWriteFrames(CMD_WRITE_FLASH, global ? 0 : address(this.slot), target.subarray(at, at + NG_RECORD));
          progress(global ? 'Writing shared controller settings…' : 'Writing profile ' + this.slot + '…');
          this.#sent = sending = true;
          for (const frame of frames) await t.send(frame);
          sending = false;
          await checkStatus(t, global);
        };
        if (plan.global) await transfer(true);
        if (plan.profile) await transfer(false);
        if (t.pace) await sleep(60);
        const actual = await records(stick, this.slot, progress);
        if (!same(target, actual)) throw new Error('The V20 readback differs from the draft.');
      } finally {
        // A selector could become payload in a broken, incomplete long write.
        if (!sending) await restore(t, this.slot);
      }
      // Preserve the post-write image only after the selector was restored.
      this.#expected = copies.map(({ slot, data }) => ({
        slot, data: slot === this.slot ? target : concat(target.subarray(0, NG_RECORD), data.subarray(NG_RECORD)),
      }));
    } catch (error) {
      if (!this.#sent) throw error;
      throw new Error('The write may be incomplete. ' + (error instanceof Error ? error.message : String(error)) +
        ' Keep the backup. Restart the device and read both records before further changes.');
    } finally { this.#busy = false; }
  }
}

export async function readPair(t: Transport, info: Capability, slot: number, progress: Progress) {
  return (await NgRead.read(t, info, slot, progress)).original;
}
