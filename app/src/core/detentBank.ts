// VKBDevCfg-C 0.94.52, TForm49. A .dtb contains a 4 KiB detent library.
// It isn't an XT2 controller block despite the identical byte count.
export const DETENT_BANK_SIZE = 4096;
export const BANK_SETS = 99;
export const TECS_SETS = 5;
export const TECS_SLOTS = 5;
const COUNTS = 5, TITLE = 0x68, NAMES = 0x78, DATA = 0x6a8;
const SIZE = 8, NAME = 16, SET = SIZE * TECS_SLOTS;
export const BANK_CAPACITY = (DETENT_BANK_SIZE - DATA) / SIZE;

function check(index: number, limit: number) {
  if (!Number.isInteger(index) || index < 0 || index >= limit) throw new Error('Select an existing detent set.');
  return index;
}

// Set names are single-byte, zero-terminated strings in the utility's
// local code page. Keep unfamiliar bytes intact and only create ASCII.
export function readDetentName(data: Uint8Array, at: number) {
  const bytes = data.subarray(at, at + NAME);
  const end = bytes.indexOf(0);
  const value = bytes.subarray(0, end < 0 ? NAME : end);
  return Array.from(value, v => v >= 32 && v < 127 ? String.fromCharCode(v) : '�').join('');
}

function encodeName(label: string) {
  if (!/^[ -~]{0,15}$/.test(label)) throw new Error('Use up to 15 printable ASCII characters for the name.');
  const result = new Uint8Array(NAME);
  result.set(new TextEncoder().encode(label));
  return result;
}

function controllerName(index: number) { return 0x740 + NAME * check(index, TECS_SETS); }
function controllerStart(index: number) { return 0xb10 + SET * check(index, TECS_SETS); }
function controller(data: Uint8Array) {
  if (data.length !== DETENT_BANK_SIZE) throw new Error('Choose a complete XT2 controller profile.');
}

export function tecsName(profile: Uint8Array, index: number) {
  controller(profile);
  return readDetentName(profile, controllerName(index));
}

export function renameTecs(profile: Uint8Array, index: number, name: string) {
  controller(profile);
  profile.set(encodeName(name), controllerName(index));
}

export function newDetentBank() {
  const data = new Uint8Array(DETENT_BANK_SIZE);
  data.set(encodeName('Presets'), TITLE);
  return data;
}

export function detentBank(data: Uint8Array) {
  if (data.length !== DETENT_BANK_SIZE) throw new Error('A TECS detent database must contain exactly 4,096 bytes.');
  // The generated database has indices 1..99. An extra iteration in the
  // display loop reads the first byte of the title as a count. Never do so.
  let used = 0;
  const sets = Array.from({ length: BANK_SETS }, (_, index) => {
    const count = data[COUNTS + index] & 15;
    const start = DATA + used * SIZE;
    if (count > TECS_SLOTS || used + count > BANK_CAPACITY)
      throw new Error('Invalid record count in detent set ' + (index + 1) + '.');
    const name = readDetentName(data, NAMES + NAME * index);
    used += count;
    return { index, count, start, name };
  });
  return { name: readDetentName(data, TITLE), sets, used, remaining: BANK_CAPACITY - used };
}

export function renameBank(data: Uint8Array, label: string, index?: number) {
  detentBank(data);
  const next = data.slice();
  next.set(encodeName(label), index === undefined ? TITLE : NAMES + NAME * check(index, BANK_SETS));
  return next;
}

export function readBankSet(data: Uint8Array, index: number) {
  const { start, count } = detentBank(data).sets[check(index, BANK_SETS)];
  return { label: data.slice(NAMES + NAME * index, NAMES + NAME * (index + 1)), records: data.slice(start, start + count * SIZE) };
}

export function readTecsSet(profile: Uint8Array, index: number) {
  controller(profile);
  const at = controllerStart(index), title = controllerName(index);
  const records: number[] = [];
  for (let i = 0; i < TECS_SLOTS; i++) {
    const row = at + i * SIZE;
    if (profile[row] & 7) records.push(...profile.subarray(row, row + SIZE));
  }
  return { label: profile.slice(title, title + NAME), records: Uint8Array.from(records) };
}

type Entry = ReturnType<typeof readBankSet>;
const empty = (): Entry => ({ label: new Uint8Array(NAME), records: new Uint8Array() });

/** Repack a single entry. Preserve all other sets, header bytes, unknown
 * flag nibbles, and any unused tail. Refuse to grow into nonzero data. */
export function storeBankSet(data: Uint8Array, index: number, item: Entry = empty()) {
  const { used, sets } = detentBank(data);
  const { count, start } = sets[check(index, BANK_SETS)];
  const length = item.records.length / SIZE;
  if (item.label.length !== NAME || !Number.isInteger(length) || length > TECS_SLOTS)
    throw new Error('A detent set holds up to five eight-byte records.');
  const delta = length - count;
  if (used + delta > BANK_CAPACITY) throw new Error('The detent database is full.');
  const end = DATA + used * SIZE;
  const tail = end + delta * SIZE;
  if (delta > 0 && data.subarray(end, tail).some(v => v))
    throw new Error('Unindexed data follows the last detent. Save to a different database.');
  const next = data.slice();
  next.copyWithin(start + item.records.length, start + count * SIZE, end);
  if (delta < 0) next.fill(0, tail, end);
  next.set(item.records, start);
  next.set(item.label, NAMES + NAME * index);
  next[COUNTS + index] = (data[COUNTS + index] & 0xf0) | length;
  return next;
}

export function swapBankSets(data: Uint8Array, from: number, to: number) {
  const a = readBankSet(data, from), b = readBankSet(data, to);
  // Shrink the longer entry first so the operation also works at capacity.
  return a.records.length >= b.records.length
    ? storeBankSet(storeBankSet(data, from, b), to, a)
    : storeBankSet(storeBankSet(data, to, a), from, b);
}

export function restoreTecsSet(profile: Uint8Array, target: number, item: Entry) {
  controller(profile);
  if (item.label.length !== NAME || item.records.length % SIZE || item.records.length > SET)
    throw new Error('Invalid TECS detent set.');
  const start = controllerStart(target);
  const next = profile.slice();
  next.fill(0, start, start + SET);
  next.set(item.records, start);
  next.set(item.label, controllerName(target));
  return next;
}

export type DetentFile = { name: string; data: Uint8Array };
export async function openDetentFile(file: File): Promise<DetentFile> {
  if (!/\.dtb$/i.test(file.name) || file.size !== DETENT_BANK_SIZE)
    throw new Error('Choose a 4,096-byte TECS detent database (.dtb).');
  const data = new Uint8Array(await file.arrayBuffer());
  detentBank(data);
  return { name: file.name, data };
}
