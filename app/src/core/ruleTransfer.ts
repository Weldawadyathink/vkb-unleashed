import { hex } from './bytes';
import { MAX_RULES, validateRules, validGameName, type GameRule } from './games';
import type { Profile } from './library';

const FORMAT = 'vkb-unleashed/game-rules/1';
const fileDigest = async (p: Profile) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', p.file.slice())), '');
export type GameTemplate =
  | { game: string; type: 'library'; name: string; sha256: string }
  | { game: string; type: 'slot'; slot: number };
export type Match = { template: GameTemplate; profile?: Profile; conflict: boolean };

function validateTemplates(data: unknown): GameTemplate[] {
  if (!data || typeof data !== 'object' || !('format' in data) || data.format !== FORMAT || !('rules' in data) ||
      !Array.isArray(data.rules) || !data.rules.length || data.rules.length > MAX_RULES)
    throw new Error('Choose a VKB Unleashed game rules file with 1–64 rules.');
  const seen = new Set<string>();
  return data.rules.map((r): GameTemplate => {
    if (!r || !validGameName(r.game)) throw new Error('Each game needs an executable name without a path.');
    const key = r.game.toLowerCase();
    if (seen.has(key)) throw new Error('The file contains duplicate game or exit rules.');
    seen.add(key);
    // Use only display names, file hashes and slot numbers. A template cannot carry
    // a local profile ID, permission to write, or a previously verified slot.
    if (r.type === 'slot' && Number.isInteger(r.slot) && r.slot >= 0 && r.slot <= 7)
      return { type: 'slot', game: r.game, slot: r.slot };
    if (r.type === 'library' && typeof r.name === 'string' && r.name.trim() && r.name.length <= 120 &&
        !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(r.name) &&
        typeof r.sha256 === 'string' && /^[a-f0-9]{64}$/.test(r.sha256))
      return { type: 'library', game: r.game, name: r.name, sha256: r.sha256 };
    throw new Error('Invalid library profile or slot in game rules file.');
  });
}

export async function exportRules(rules: GameRule[], profiles: Profile[]) {
  const files = new Map(profiles.filter(p => p.kind === 'profile').map(p => [p.id, p]));
  const hashes = new Map<string, Promise<string>>();
  const rows = await Promise.all(validateRules(rules).map(async r => {
    const { game, slot } = r;
    if (slot !== undefined) return { game, type: 'slot', slot };
    const p = files.get(r.profile);
    if (!p || p.updated !== r.version)
      throw new Error('Edit or remove the rule for ' + (game || 'when games close') + ' to resolve a missing or modified profile.');
    if (!hashes.has(p.id)) hashes.set(p.id, fileDigest(p));
    return { game, type: 'library', name: p.name, sha256: await hashes.get(p.id) };
  }));
  return templateFile(rows);
}

export function templateFile(rows: unknown[]) {
  const rules = validateTemplates({ format: FORMAT, rules: rows });
  return new TextEncoder().encode(JSON.stringify({ format: FORMAT, rules }, null, 2) + '\n');
}

export const RULE_FILE_LIMIT = 128 * 1024;
const sizeError = 'Choose a game rules JSON file up to 128 KiB.';

export function readTemplates(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > RULE_FILE_LIMIT) throw new Error(sizeError);
  let json;
  try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new Error('Could not read the game rules JSON.'); }
  return validateTemplates(json);
}

export async function matchRules(file: Blob, profiles: Profile[], current: GameRule[]): Promise<Match[]> {
  if (!file.size || file.size > RULE_FILE_LIMIT) throw new Error(sizeError);
  const present = new Set(current.map(r => r.game.toLowerCase()));
  const items: Match[] = readTemplates(new Uint8Array(await file.arrayBuffer())).map(template => ({ template, conflict: present.has(template.game.toLowerCase()) }));
  const wanted = new Map<string, Match[]>();
  for (const item of items) {
    const t = item.template;
    if (item.conflict || t.type !== 'library') continue;
    const group = wanted.get(t.sha256);
    if (group) group.push(item);
    else wanted.set(t.sha256, [item]);
  }
  // A renamed import can still be an exact match. Prefer the original name
  // where possible, and avoid thousands of outstanding digest promises.
  const local = profiles.filter(p => p.kind === 'profile');
  for (let i = 0; i < local.length && wanted.size; i += 32) {
    const batch = local.slice(i, i + 32);
    const hashes = await Promise.all(batch.map(fileDigest));
    hashes.forEach((hash, j) => {
      const matches = wanted.get(hash);
      if (!matches) return;
      const p = batch[j];
      for (const match of matches)
        if (!match.profile || match.template.type === 'library' && p.name === match.template.name) match.profile = p;
      if (matches.every(m => m.template.type === 'library' && m.profile?.name === m.template.name)) wanted.delete(hash);
    });
  }
  return items;
}

/** Slot fingerprints must come from a new review on the destination device. */
export function copyRules(current: GameRule[], chosen: Match[], reviewed: ReadonlyMap<number, { slot: number; fingerprint: string }>) {
  if (!chosen.length) throw new Error('Select at least one game rule.');
  const additions = chosen.map(({ template: t, profile, conflict }): GameRule => {
    if (conflict) throw new Error('A rule already exists for this game or exit action.');
    if (t.type === 'slot') {
      const check = reviewed.get(t.slot);
      if (!check || check.slot !== t.slot) throw new Error('Review the destination slot first.');
      return { game: t.game, enabled: false, automatic: true, slot: t.slot, fingerprint: check.fingerprint };
    }
    if (profile?.kind !== 'profile') throw new Error('Transfer the matching library profile first.');
    return { game: t.game, enabled: false, automatic: false, profile: profile.id, version: profile.updated };
  });
  return validateRules([...current, ...additions]);
}
