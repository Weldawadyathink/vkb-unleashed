// Which control sits on which line.
//
// Map module-relative line numbers in VKBDevCfg's Visual Diagram to the registers
// in the profile. A physical name supplied by the device takes precedence.
import { twoEncoders, type GladiatorParts } from './gladiator';
import { stecsControls, type StecsInserts } from './stecs';
import { gripLines } from './grip';
import { matchesGrip, scgModule, type ScgConfiguration } from './scg';

const EXT_AT = 0x330;

/** A grip's controls, numbered from 1 inside the grip. */
type Table = Record<number, string>;

const hat = (first: number, name: string, order = ['down', 'up', 'left', 'right']): Table =>
  Object.fromEntries(order.map((dir, i) => [first + i, `${name} ${dir}`]));

const SCG: Table = {
  1: 'Trigger 2', 2: 'Trigger 1', 3: 'D1 (pinky)', 4: 'A2', 5: 'Mini-stick push', 6: 'A3 push', 7: 'A4 push', 8: 'B1',
  ...hat(9, 'A1'), ...hat(13, 'A3'), ...hat(17, 'A4'), ...hat(21, 'C1'),
  25: 'C1 push', 26: 'A1 push', 27: 'Rapid fire up', 28: 'Rapid fire down',
};
// The vendor's diagram for the left-hand grip has A4's left and right exchanged. A real left-hand stick does not:
// its owner found A4 left on the same line as on the right-hand grip, which is also what keeps the factory button
// numbers running clockwise. So both grips share one table.
const SCG_L: Table = SCG;

const F14: Table = {
  1: 'Trigger 2', 2: 'Trigger 1', 3: 'Button', 4: 'Weapon select push', 5: 'Button', 6: 'Trigger (lower)', 7: 'Pinky', 8: 'Hat push',
  9: 'Hat down', 10: 'Hat left', 11: 'Hat right', 12: 'Hat up',
  13: 'Weapon select 1', 14: 'Weapon select 2', 15: 'Weapon select 3', 16: 'Weapon select 4',
};

const KG12: Table = {
  1: 'Hat down', 2: 'Hat left', 3: 'Hat right', 4: 'Hat up', 5: 'Button', 6: 'Trigger', 7: 'Trigger (lower)', 8: 'Button',
};

const MCG_COMMON: Table = {
  ...hat(1, 'MANVR', ['up', 'down', 'left', 'right']), 5: 'MANVR push', 8: 'Ring',
  9: 'DC left', 10: 'DC right', 11: 'DC up', 12: 'DC down', 13: 'DC push',
  14: 'LVLNG', 15: 'AP OFF', 16: 'GUN',
  17: 'RESET down', 18: 'RESET up', 19: 'RESET left', 20: 'RESET right', 21: 'RESET push',
};
const MCG: Table = { ...MCG_COMMON, 6: 'Trigger 1', 7: 'Trigger 2', 22: 'GATE CONT push', 23: 'MASTER MODE push' };
const MCGU: Table = {
  ...MCG_COMMON, 6: 'Trigger', 7: 'Trigger', 22: 'MASTER MODE push', 23: 'GATE CONT push',
  25: 'GATE CONT down', 26: 'GATE CONT left', 27: 'GATE CONT up', 28: 'GATE CONT right',
  29: 'MASTER MODE down', 30: 'MASTER MODE left', 31: 'MASTER MODE up', 32: 'MASTER MODE right',
  33: 'Mini-stick push', 34: 'Mini-stick push',
};

const THQ: Table = { 1: 'A1', 2: 'A2', 3: 'A3', 4: 'A4', 5: 'B1', 6: 'C1', 7: 'C2', 8: 'B2' };
const THQ_WW2: Table = { ...THQ, 9: 'Grip 6', 10: 'Grip 5', 11: 'Grip 4', 12: 'Grip 1', 13: 'Grip contact 13', 14: 'Grip 2' };
const SEM: Table = {
  1: 'A1', 2: 'A2', 3: 'B1', 4: 'B2', 5: 'B3', 6: 'Sw1 +', 7: 'Sw1 centre', 8: 'Sw1 −',
  9: 'Sw2 +', 10: 'Sw2 centre', 11: 'Sw2 −', 12: 'Start', 13: 'Mode 1', 14: 'Mode 2', 15: 'Mode 3',
  16: 'Mode 4', 17: 'C1', 18: 'Flaps 1', 19: 'Flaps 2', 20: 'Flaps 3', 21: 'Flaps 4',
  22: 'Landing gear down', 23: 'Landing gear centre', 24: 'Landing gear up',
};
const SEM_VERTICAL: Table = { ...SEM, 22: 'Landing gear up', 24: 'Landing gear down' };
const FSM: Table = {
  1: 'HDG', 2: 'TRK', 3: 'NAV', 4: 'APR', 5: 'ALT', 6: 'LVL', 7: 'VNAV', 8: 'IAS',
  9: 'AP', 10: 'FD', 11: 'YD', 12: 'VS', 13: 'Avionics', 14: 'Landing lights', 15: 'Strobe', 16: 'Nav lights',
  17: 'HDG/TRK A', 18: 'HDG/TRK B', 19: 'ALT SEL A', 20: 'ALT SEL B', 21: 'VS A', 22: 'VS B',
  23: 'HDG/TRK sync', 24: 'ALT SEL sync',
};
const STEM: Table = {
  1: 'A1', 2: 'A2', 3: 'C1', 4: 'B1', 5: 'B2', 6: 'B3', 7: 'B4', 8: 'B5',
  9: 'Sw1 +', 10: 'Sw1 centre', 11: 'Sw1 −', 12: 'Sw2 +', 13: 'Sw2 centre', 14: 'Sw2 −',
  15: 'Toggle up', 16: 'Toggle down', 17: 'EN1 A', 18: 'EN1 B', 19: 'EN2 A', 20: 'EN2 B',
  21: 'EN1 push', 22: 'EN2 push', 23: 'Up', 24: 'Down',
};

export interface LayoutHints { gladiator?: GladiatorParts; inserts?: StecsInserts; scg?: Readonly<Record<number, ScgConfiguration | undefined>>; verticalSEM?: number[] }

function moduleTable(type: number, address: number, vertical: boolean, info?: ScgConfiguration) {
  if (type === 26 || type === 27) {
    // SCG-M shares the standard contact table. Only name the optional contacts when present.
    const table = { ...SCG };
    const detected = info?.family === 'SCG-M' ? info : undefined;
    if (!detected?.thumbHat) for (let i = 21; i <= 24; i++) delete table[i];
    if (!detected || detected.miniStick) delete table[26];
    if (!detected?.miniStick) delete table[5];
    return { name: type === 26 ? 'SCG-M R' : 'SCG-M L', table };
  }
  if (type === 13) return { name: 'SEM', table: vertical ? SEM_VERTICAL : SEM };
  if (type === 14) return address === 0x1b ? { name: 'THQ WWII', table: THQ_WW2 } : { name: 'THQ', table: THQ };
  if (type === 16) return { name: 'FSM-GA', table: FSM };
  if (type === 18) return { name: 'STEM', table: STEM };
  return GRIPS[type];
}

/** External-device type (record byte 2, low five bits) to the grip table the vendor draws for it. */
const GRIPS: Record<number, { name: string; table: Table }> = {
  3: { name: 'KG12', table: KG12 }, 4: { name: 'KG12', table: KG12 },
  7: { name: 'MCG', table: MCG }, 8: { name: 'SCG', table: SCG }, 9: { name: 'SCG-L', table: SCG_L },
  11: { name: 'F14', table: F14 }, 12: { name: 'MCG Ultimate', table: MCGU },
};

/** The Gladiator NXT / EVO base keeps the first register (lines 1 to 8) for its own controls. */
const GLADIATOR_BASE: Table = {
  1: 'En2 (encoder)', 2: 'En2 (encoder)', 3: 'Sw1 up', 4: 'Sw1 down', 5: 'F3', 6: 'F1', 7: 'F2',
};
/** USB product ids the vendor tool treats as that family. */
const isGladiator = (productId: number) =>
  (productId >= 0x0200 && productId <= 0x21ff) || (productId >= 0x3200 && productId <= 0x41ff);

/** `key` is a stable handle for a control ("a3.up", "trigger.1"), whichever line it turns out to be on. */
export interface Control { key: string; name: string; owner: string; detected?: string; custom?: boolean; stecsRef?: number }

const keyOf = (name: string) => name.replace(/\s*\(.*?\)/g, '').trim().toLowerCase().replace(/\s+/g, '.');

/** Registers an external device claims: eight lines each, the first register numbered from 1. */
export function extRegisters(block: Uint8Array, index: number): { type: number; first: number; count: number } {
  const at = EXT_AT + 16 * index;
  return { type: block[at + 2] & 0x1f, first: (block[at + 4] & 0x0f) || 16, count: ((block[at + 4] | (block[at + 5] << 8)) & 0x1f0) >> 4 };
}

/** Control names by 1-based line, for the lines this configuration's hardware is known to use. */
export function wiring(block: Uint8Array, productId?: number, labels?: Map<number, string>, hints?: LayoutHints,
  names?: ReadonlyMap<number, string>): Map<number, Control> {
  const out = stecsControls(productId, hints?.inserts);
  let registerOneFree = true, gripOnTwo = false;
  for (let k = 0; k < 8; k++) {
    const { type, first, count } = extRegisters(block, k);
    if (!type) continue;
    if (first === 1) registerOneFree = false;
    const scg = hints?.scg?.[k];
    const part = moduleTable(type, block[EXT_AT + 16 * k], !!hints?.verticalSEM?.includes(k),
      scg && matchesGrip(scgModule(block, k), scg) ? scg : undefined);
    if (!part) continue;
    if (first === 2 && (GRIPS[type] || type === 26 || type === 27)) gripOnTwo = true;
    const base = 8 * (first - 1), limit = base + 8 * count;
    for (const [n, name] of Object.entries(part.table)) {
      const line = base + +n;
      if (line <= limit && line <= 128) out.set(line, { key: GRIPS[type] ? keyOf(name) : 'module.' + k + '.' + n, name, owner: part.name });
    }
  }
  // Without a product id (a file), a grip starting on register 2 is the mark of a Gladiator base.
  const base = productId === undefined ? gripOnTwo : isGladiator(productId);
  if (base && registerOneFree) {
    const second = twoEncoders(block, hints?.gladiator);
    for (const [n, original] of Object.entries(GLADIATOR_BASE)) {
      const key = +n === 1 ? 'en.a' : +n === 2 ? 'en.b' : keyOf(original);
      const name = second && (+n === 3 || +n === 4) ? 'Base encoder 3–4 · ' + (+n === 3 ? 'A' : 'B') : original;
      out.set(+n, { key, name, owner: 'Base' });
    }
  }
  for (const kind of ['trigger', 'brake'] as const) {
    for (const { active, line, label } of gripLines(block, kind)) if (active && line <= 128 && !out.has(line))
      out.set(line, { key: kind + '.' + line, owner: kind === 'trigger' ? 'Folding trigger' : 'Brake lever', name: label });
  }
  if (labels) for (const [n, name] of labels) {
    const known = out.get(n);
    out.set(n, { ...(known ?? { key: 'usb.' + n, owner: 'USB label' }), name });
  }
  if (names) for (const [line, name] of names) {
    const known = out.get(line);
    out.set(line, { ...(known ?? { key: 'local.' + line, owner: 'Local name' }), name,
      custom: true, detected: known?.name });
  }
  return out;
}
