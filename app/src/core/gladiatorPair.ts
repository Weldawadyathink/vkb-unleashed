import { loadBlockFile } from './block';
import { chartFits } from './chart';
import { stickModel } from './identity';
import { wiring } from './wiring';

export type Hand = 'left' | 'right';
type OpenProfile = { name: string; block: Uint8Array };
export type OfflinePair = Record<Hand, OpenProfile>;
export type OpenBoth = (pair: OfflinePair) => Promise<void>;

/** Match the same rule as the Dual Gladiators workspace picker. */
export function pairedGrip(block: Uint8Array, productId?: number) {
  const { hand, mount } = stickModel(block, productId);
  if (hand && chartFits(wiring(block, productId))) return { hand, mount };
}

/** Only two ordinary profiles. Ignore names and saved USB metadata when deciding the hands. */
export function identifyPair(files: { name: string; file: Uint8Array }[]): OfflinePair | undefined {
  if (files.length !== 2) return;
  const pair: Partial<OfflinePair> = {};
  try {
    for (const { file, name } of files) {
      const block = loadBlockFile(file);
      const grip = pairedGrip(block);
      if (!grip || pair[grip.hand]) return;
      pair[grip.hand] = { name, block };
    }
  } catch { return; } // A damaged library entry must not prevent other transfers.
  if (pair.left && pair.right) return { left: pair.left, right: pair.right };
}
