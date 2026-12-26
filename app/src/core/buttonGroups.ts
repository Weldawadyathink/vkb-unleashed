import { getBits, setBits } from './schema';
import { choice, computed, flag, setting, verified, type Setting } from './settings';

// Shared byte after opcode 0x5c. The high three bits select group 1–7.
// A stored value of 7 is a separate function (ButAlt), never an eighth group.
export function radioFields(at: number, standard = false): Setting[] {
  const evidence = standard ? verified : {};
  return [
    setting('Radio group', at, 5, 3, { min: 1, max: 7, offset: 1, ...evidence }),
    flag('Master at startup', at, 0, evidence),
    flag('Alternate action', at, 1),
  ];
}

export function latchFields(at: number, standard = false): Setting[] {
  const evidence = standard ? verified : {};
  return [
    flag('Start on', at, 0, evidence),
    computed('Pulse', b => +!(b[at] & 2), (b, n) => setBits(b, at, 1, 1, 1 - n), { toggle: true, ...evidence }),
    // The two-bit selector reads 3, 2, 1, 0 for Off through Set 3. The
    // vendor writer clears bit 4 as part of an explicit set change. Leave
    // that bit untouched when modifying a different field or reading a file.
    computed('Reset set', b => getBits(b, at, 2, 2) ^ 3, (b, n) => {
      if ((getBits(b, at, 2, 2) ^ 3) !== n) setBits(b, at, 2, 3, n ^ 3);
    }, { choices: ['Off', 'Set 1', 'Set 2', 'Set 3'] }),
  ];
}

// Sync set 0 is Set 1, whereas the latch's own reset set 0 means Off.
export function syncFields(b: Uint8Array, at: number, standard = false): Setting[] {
  const sync = !!(b[at] & 128);
  const fields = [computed('Synchronize mode', d => d[at] >> 7, (d, v) => {
    if (d[at] >> 7 === v) return;
    setBits(d, at, 7, 1, v);
    // SET requires BA. Do not clear inactive switches or reserved bits.
    if (!v) d[at] |= 2;
  }, { choices: ['Set', 'Sync'] })];
  if (sync) {
    fields.push(flag('Toggles', at, 0), flag('Alternate latches', at, 1));
    if (standard) fields.push(flag('Boolean functions', at, 6));
  }
  if (b[at] & 2) fields.push(choice('Sync set', at, 3, 2, ['Set 1', 'Set 2', 'Set 3', 'All']));
  return fields;
}

export interface RadioContact {
  index: number;
  at: number;
  group: number;
  master: boolean;
  alternate: boolean;
}

export type RadioTable = (b: Uint8Array) => RadioContact[];

export function radioContacts(b: Uint8Array, address: (i: number) => number, standalone: (i: number) => boolean) {
  const contacts: RadioContact[] = [];
  for (let i = 0; i < 128; i++) {
    const at = address(i);
    if (b[at] !== 0x5c || b[at + 1] >= 0xe0 || !standalone(i)) continue;
    const data = b[at + 1];
    contacts.push({ index: i, at: at + 1, group: (data >> 5) + 1, master: !!(data & 1), alternate: !!(data & 2) });
  }
  return contacts;
}

export function radioWarnings(contacts: RadioContact[]) {
  const groups = new Map<number, number[]>();
  for (const c of contacts) if (c.master) {
    const lines = groups.get(c.group) ?? [];
    lines.push(c.index + 1);
    groups.set(c.group, lines);
  }
  return Array.from(groups).filter(([, lines]) => lines.length > 1)
    .map(([group, lines]) => 'Radio group ' + group + ' has multiple startup selections on lines ' + lines.join(', ') + '.');
}

// Resolve again against the current draft before editing. A continuation
// byte that happens to be 0x5C must never turn into a group member.
export function chooseRadioMaster(b: Uint8Array, table: RadioTable, index: number, group: number) {
  const members = table(b).filter(c => c.group === group);
  if (!members.some(c => c.index === index)) throw new Error('The selected contact is no longer in this radio group.');
  for (const c of members) setBits(b, c.at, 0, 1, +(c.index === index));
}
