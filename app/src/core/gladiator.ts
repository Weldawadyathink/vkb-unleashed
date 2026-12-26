import { physicalFunction } from './schema';

/** A visual reference only. A replacement grip insert need not change the
 * firmware's contact table. Never infer the fitted grip from button mappings. */
export interface GladiatorParts {
  base: 'auto' | 'nxt' | 'evo';
  mini: boolean;
  thumbHat: boolean;
  rapid: boolean;
}

export const premium: GladiatorParts = { base: 'auto', mini: true, thumbHat: true, rapid: true };
export const standard: GladiatorParts = { base: 'auto', mini: false, thumbHat: false, rapid: false };

export function gripLabel(parts: GladiatorParts) {
  if (parts.mini && parts.thumbHat && parts.rapid) return 'Premium';
  if (!parts.mini && !parts.thumbHat && !parts.rapid) return 'Standard';
  return 'Custom';
}

export function twoEncoders(block: Uint8Array, parts = premium) {
  if (parts.base !== 'auto') return parts.base === 'nxt';
  return physicalFunction(block, 0).kind === 'Encoder' && physicalFunction(block, 2).kind === 'Encoder';
}

const keyFor = (unit: string) => 'vkb-unleashed:gladiator:' + unit;

export function loadParts(unit?: string): GladiatorParts | undefined {
  if (!unit) return;
  try {
    const saved = localStorage.getItem(keyFor(unit));
    if (!saved) return;
    const { base, mini, thumbHat, rapid } = JSON.parse(saved);
    if (['auto', 'nxt', 'evo'].includes(base) && [mini, thumbHat, rapid].every(v => typeof v === 'boolean'))
      return { base, mini, thumbHat, rapid };
  } catch { /* Storage may be disabled. Leave the diagram usable. */ }
}

export function rememberParts(unit: string, parts: GladiatorParts) {
  try {
    localStorage.setItem(keyFor(unit), JSON.stringify(parts));
    return true;
  } catch { return false; }
}
