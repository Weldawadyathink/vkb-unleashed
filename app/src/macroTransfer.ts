import { rc4 } from './core/bytes';
import { saveBank } from './core/library';
import { bankForWrite, BANK_SIZE, legacyMacroProfile, macroProblems, macroSupport, sameBank, validateBank } from './core/macros';
import { longWriteFrames, sleep, type Stick } from './core/protocol';
import { exclusive, preflight, type Progress, type Session } from './session';

export async function readMacroBank(stick: Stick, token: Uint8Array, legacy = false) {
  const data = await stick.longRead(6, BANK_SIZE);
  return validateBank(rc4(data, token.subarray(0, 15)), legacy);
}

function checkSupport(session: Session) {
  if (!macroSupport(session.original)) throw new Error('This firmware uses earlier macro timings. Use the offline editor for conversion.');
}

async function check(session: Session) {
  checkSupport(session);
  const { stick, token, assertCurrent } = await preflight(session);
  const legacy = legacyMacroProfile(session.original);
  const read = await readMacroBank(stick, token, legacy);
  if (legacy && !sameBank(read, await readMacroBank(stick, token, legacy)))
    throw new Error('The legacy macro bank changed between reads. Reconnect before continuing.');
  assertCurrent();
  return { stick, token, read, assertCurrent };
}

export function readMacros(session: Session) {
  return exclusive(session, async () => (await check(session)).read);
}

/** VKB sends the bank as a single long write with no status transaction. Require exact readback. */
export async function writeMacros(session: Session, original: Uint8Array, draft: Uint8Array, progress: Progress, legacy = false) {
  checkSupport(session);
  if (legacy !== legacyMacroProfile(session.original)) throw new Error('The macro timing format does not match the controller.');
  const before = validateBank(original, legacy).slice();
  const { payload: next } = bankForWrite(before, draft, legacy);
  if (sameBank(before, next)) throw new Error('No macro changes to write.');
  const { errors } = macroProblems(next, session.original, legacy);
  if (errors.length) throw new Error(errors[0]);
  return exclusive(session, async () => {
    progress('Checking controller identity, profile and macro bank…');
    const { stick, token, read, assertCurrent } = await check(session);
    if (!sameBank(read, before)) throw new Error('Macros changed on the controller. Read the bank again before writing.');
    if (session.source === 'device') {
      progress('Saving and verifying a macro backup…');
      await saveBank(session, read, 'Before macro write · ' + new Date().toLocaleString(), true, legacy);
      progress('Checking the macro bank after backup…');
      assertCurrent();
      if (!sameBank(await readMacroBank(stick, token, legacy), before))
        throw new Error('Macros changed during the backup. Read the bank again before writing.');
    }
    progress('Writing macro bank…');
    assertCurrent();
    try {
      const t = stick.transport;
      for (const frame of longWriteFrames(7, 0, rc4(next, token.subarray(0, 15)))) {
        await t.send(frame);
        await sleep(t.pace);
      }
      progress('Reading all 1,024 bytes back…');
      if (t.pace) await sleep(150);
      const verified = await readMacroBank(stick, token, legacy);
      if (!sameBank(verified, next)) throw new Error('The macro bank read back differently.');
      return verified;
    } catch (err) {
      throw new Error('Unverified macro write. Read the controller before trying again. ' +
        (err instanceof Error ? err.message : String(err)));
    }
  });
}

export async function readMacroFile(file: Blob) {
  if (file.size !== BANK_SIZE) throw new Error('Choose a 1,024-byte VKB .mcr file.');
  return validateBank(new Uint8Array(await file.arrayBuffer()));
}
