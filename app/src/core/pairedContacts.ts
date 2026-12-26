import { blockCrcOk, writeRefusal, withFixedCrc } from './block';
import { chartFits, gladiatorChart, roleOf, rowSends, setButton } from './chart';
import type { GladiatorParts } from './gladiator';
import type { Hand } from './gladiatorPair';
import { stickModel } from './identity';
import { referencedLines } from './physical';
import { logicalEntry, logicalFunction } from './schema';
import type { Control } from './wiring';

export interface GripDraft {
  block: Uint8Array;
  controls: ReadonlyMap<number, Control>;
  parts?: GladiatorParts;
  productId?: number;
  original: Uint8Array;
}
export type GripDrafts = Record<Hand, GripDraft>;
type Contact = { line: number; name: string; outputs: string[]; button?: number; referenced: boolean };
export type ContactPair = {
  id: string; group: string; title: string; label: string;
  left?: Contact; right?: Contact;
};

function singleButton(block: Uint8Array, line: number) {
  if (roleOf(block, line) !== 'button' || block[logicalEntry(line - 1) + 1] !== 255) return;
  const n = logicalFunction(block, line - 1).button;
  if (n !== null && n >= 1 && n <= 127 && n <= block[0x1d]) return n;
}

/** Match the fitted part and contact key. A module can move the same contact
 * to a different register, and the same line can serve two different parts. */
export function contactPairs(drafts: GripDrafts) {
  const rows = new Map<string, ContactPair>();
  for (const hand of ['left', 'right'] as const) {
    const { original, block, controls, parts, productId } = drafts[hand];
    if (stickModel(block, productId).hand !== hand || !chartFits(controls))
      throw new Error('Check the grip in the ' + hand + ' draft before comparing the pair.');
    const byKey = new Map<string, number>();
    for (const [n, c] of controls) byKey.set(c.key, byKey.has(c.key) ? 0 : n);
    const refs = referencedLines(block, 'routes');
    const { groups, second, mini } = gladiatorChart(original, parts);
    for (const g of groups) {
      const group = g.id === 'sw1' && second ? 'encoder2' : g.id === 'a1' && mini ? 'mini' :
        g.id === 'c1' && g.rows.length === 1 ? 'thumb' : g.id;
      for (const r of g.rows) {
        const id = group + ':' + r.key;
        const row: ContactPair = rows.get(id) ?? { id, group, title: g.title, label: r.label };
        rows.set(id, row);
        const line = byKey.get(r.key);
        if (!line) continue; // An ambiguous contact must never be a copy target.
        row[hand] = {
          line, name: controls.get(line)!.name, button: singleButton(block, line), referenced: refs.has(line),
          outputs: ([0, 1, 2] as const).map(layer => {
            const { text, via } = rowSends(block, line, layer);
            return via === line ? text : text + ' (line ' + via + ')';
          }),
        };
      }
    }
  }
  return [...rows.values()];
}

export const partner = (hand: Hand): Hand => hand === 'left' ? 'right' : 'left';
export const differsOn = (p: ContactPair, layer: number) => !p.left || !p.right || p.left.outputs[layer] !== p.right.outputs[layer];

export function copyRestriction(drafts: GripDrafts, target: Hand, scope: 'axes' | 'buttons' = 'buttons') {
  const a = drafts[target].block, b = drafts[partner(target)].block;
  if (!blockCrcOk(a) || !blockCrcOk(b)) return 'Both drafts need verified checksums.';
  if (writeRefusal(a, b)) return 'A copy needs the same controller type, header, format and firmware.';
  if (scope === 'buttons' && !(a[0xb] & b[0xb] & 8)) return 'Check logical mapping on both sticks.';
  return '';
}

export function unavailable(row: ContactPair, drafts: GripDrafts, target: Hand) {
  const from = row[partner(target)], to = row[target];
  if (!from || !to) return 'No matching contact';
  if (!from.button || !to.button) return 'Needs one plain joystick button on each side';
  if (from.button === to.button) return 'Already matches';
  if (from.button > drafts[target].block[0x1d]) return 'Outside the receiving button range';
  if (to.referenced) return 'Another setting uses this line';
  return '';
}

/** Translate only normal button numbers. All routing, shifts, calibration,
 * secondary actions, grip records and other device settings stay local. */
export function matchButtons(drafts: GripDrafts, target: Hand, ids: ReadonlySet<string>) {
  const stop = copyRestriction(drafts, target);
  if (stop) throw new Error(stop);
  const chosen = contactPairs(drafts).filter(pair => ids.has(pair.id));
  if (!ids.size || chosen.length !== ids.size) throw new Error('Select matching contacts again.');
  const { block, original } = drafts[target];
  const next = block.slice();
  const changes = chosen.map(pair => {
    const why = unavailable(pair, drafts, target);
    if (why) throw new Error(why);
    const { line, name, button } = pair[target]!;
    const after = pair[partner(target)]!.button!;
    setButton(next, original, line, 0, after);
    return { line, name, before: button!, after };
  });
  const shared = new Map<number, number[]>();
  const wanted = new Set(changes.map(change => change.after));
  const reserved = referencedLines(next);
  for (let n = 1; n <= 128; n++) {
    if (!drafts[target].controls.has(n) && !reserved.has(n)) continue;
    const at = logicalEntry(n - 1);
    const primary = logicalFunction(next, n - 1).button;
    if (primary === null) continue;
    for (const button of new Set([primary, next[at + 1] + 1])) {
      if (wanted.has(button)) shared.set(button, [...(shared.get(button) ?? []), n]);
    }
  }
  const duplicates = [...shared].filter(([, lines]) => lines.length > 1);
  return { changes, updated: withFixedCrc(next), duplicates };
}
