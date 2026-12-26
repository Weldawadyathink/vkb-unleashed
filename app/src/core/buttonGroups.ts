import { getBits, setBits } from './schema';
import { computed, flag, setting, verified, type Setting } from './settings';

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
