/** VKB-Link 0.8.2 KBD_BIND1 / KBD_BIND2. The two groups occupy separate bytes. */
export const modifiers = ['Shift 1', 'Shift 2', 'Sub 1', 'Sub 2', 'Sub 3', 'Sub 4', 'Sub 5', 'Sub 6', 'Sub 7'];
export function shiftBit(index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= modifiers.length) throw new Error('Unknown modifier.');
  return 1 << (index < 2 ? index : index + 6);
}

const codes = {
  Off: [], Control: ['ControlLeft', 'ControlRight'], Alt: ['AltLeft', 'AltRight'],
  Shift: ['ShiftLeft', 'ShiftRight'], Tab: ['Tab'],
};
export type HostKey = keyof typeof codes;
export const hostKeys = Object.keys(codes) as HostKey[];
export interface KeyBinding { key: HostKey; index: number }

/** Keep only explicitly bound key codes and distinguish opposite sides of the keyboard. */
export class ModifierKeys {
  private readonly bits = new Map<string, number>();
  private readonly down = new Set<string>();
  constructor(bindings: readonly KeyBinding[]) {
    for (const { key, index } of bindings) {
      const bit = shiftBit(index);
      for (const code of codes[key]) this.bits.set(code, (this.bits.get(code) ?? 0) | bit);
    }
  }

  change(code: string, held: boolean) {
    if (!this.bits.has(code) || held === this.down.has(code)) return;
    if (held) this.down.add(code);
    else this.down.delete(code);
    let word = 0;
    for (const key of this.down) word |= this.bits.get(key)!;
    return word;
  }

  clear() { this.down.clear(); }
}
