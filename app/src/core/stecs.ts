import type { Control } from './wiring';

// TMainForm::DevListBoxClick selects the handle and the ATEM independently.
// These IDs identify wiring layouts, not compatible firmware images.
export function stecsLayout(id?: number) {
  if (id === undefined || !((id >= 0x12b && id <= 0x12e) || (id >= 0x136 && id <= 0x13d))) return;
  return {
    atem: [0x12c, 0x12e, 0x137, 0x139, 0x13b, 0x13d].includes(id),
    handle: id < 0x136 ? 'standard' : id < 0x13a ? 'space' : 'space-left',
  } as const;
}

export const inserts = [
  { name: 'BRK', push: 21, directions: [1, 2, 4, 3] },
  { name: 'MB1', push: 22, directions: [4, 3, 2, 1] },
  { name: 'RADIO', push: 23, directions: [4, 3, 2, 1] },
  { name: 'MB2', push: 24, directions: [4, 3, 2, 1] },
  { name: 'OP EXEC', push: 25, directions: [1, 2, 4, 3] },
  { name: 'OTS', push: 20, directions: [1, 2, 3, 4] },
] as const;

// Schematic positions stay fixed while a swap can move the USB lines of every
// following insert. Part 0 is the push, then up, down, left and right.
export const insertContact = (slot: number, part = 0) => 100 + slot * 5 + part;

/** Module data starts after the 12-byte feature response header. TForm36 requests slot two.
 * The low and high nibbles give detected and configured types. A mini-stick uses
 * one physical push contact. Leave uncertain directions unnamed on a mismatch. */
export function stecsInserts(bytes: Uint8Array) {
  if (bytes.length < 8) throw new Error('Incomplete throttle grip response.');
  const version = bytes[0] | bytes[1] << 8;
  if (!version || version === 0xffff) throw new Error('The grip did not return a version.');
  const count = version > 0x1265 ? 6 : 5;
  if (bytes.length < count + 3) throw new Error('Incomplete throttle grip response.');
  const modules = inserts.slice(0, count).map(({ name }, i) => {
    const detected = bytes[3 + i] & 15, configured = bytes[3 + i] >> 4;
    const ok = detected === configured && [1, 3, 5, 7].includes(detected);
    return { name, detected, configured, ok };
  });
  return { version, buttons: bytes[2], modules };
}

export type StecsInserts = ReturnType<typeof stecsInserts>;

const base: Record<number, string> = {
  1: 'SYS', 2: 'Start', 3: 'Selector 1', 4: 'Selector 2', 5: 'Selector 3', 6: 'Selector 4', 7: 'Selector 5',
};
const atem: Record<number, string> = {
  9: 'Rotate A', 10: 'Rotate B', 11: 'Safe', 12: 'Position 1', 13: 'Position 2', 14: 'Position 3',
  15: 'Position 4', 16: 'Armed', 17: 'Hat up', 18: 'Hat down', 19: 'Hat right', 20: 'Hat left', 21: 'Hat push',
};
const standard: Record<number, string> = {
  9: 'Left trigger', 10: 'Left TRG', 11: 'Weapon select', 12: 'RST', 13: 'Encoder 1 A', 14: 'Encoder 1 B',
  15: 'Encoder 2 A', 16: 'Encoder 2 B', 17: 'Right trigger', 18: 'Right TRG', 19: 'ENT',
};
const space: Record<number, string> = {
  9: 'B1', 10: 'Trigger', 11: 'B2', 12: 'Push', 13: 'Speed limit A', 14: 'Speed limit B',
  15: 'Pointer push', 16: 'Hat 1 push', 17: 'Pointer up', 18: 'Pointer down', 19: 'Pointer left',
  20: 'Pointer right', 21: 'Hat 1 left', 22: 'Hat 1 right', 23: 'Hat 1 down', 24: 'Hat 1 up',
  25: 'H1 down', 26: 'H1 up', 27: 'H1 push', 28: 'H2 left', 29: 'H2 right', 30: 'H2 push',
};

export function stecsControls(id?: number, info?: StecsInserts) {
  const out = new Map<number, Control>();
  const layout = stecsLayout(id);
  if (!layout) return out;
  const positions: Record<number, number> = {};
  const fill = (owner: string, labels: Record<number, string>, offset = 0) => {
    for (const [n, name] of Object.entries(labels)) {
      const line = offset + Number(n);
      out.set(line, { key: 'stecs.' + line, name, owner, stecsRef: positions[+n] ?? +n });
    }
  };
  fill('STECS base', base);
  if (layout.atem) fill('ATEM', atem);
  const offset = layout.atem ? 16 : 0;
  if (layout.handle !== 'standard') {
    if (layout.handle === 'space-left') for (let n = 25; n <= 27; n++) positions[n] = n + 6;
    fill('STECS Space', layout.handle === 'space' ? space : { ...space, 25: 'H3 down', 26: 'H3 up', 27: 'H3 push' }, offset);
    return out;
  }
  const grip = { ...standard };
  let first = 26;
  let known = true;
  for (let i = 0; i < inserts.length; i++) {
    const { push, name, directions } = inserts[i];
    const record = info?.modules[i];
    if (i < 5 || record) {
      grip[push] = name + ' push';
      positions[push] = insertContact(i);
    }
    if (!record?.ok) known = false;
    // Later direction offsets depend on every preceding insert.
    if (!known || !record || record.detected === 7 || record.detected === 1) continue;
    const count = record.detected - 1;
    const mapping = count === 2 && i >= 1 && i <= 3 ? [2, 1] : directions;
    for (let n = 0; n < count; n++) {
      const line = first + mapping[n] - 1;
      grip[line] = name + ' ' + ['up', 'down', 'left', 'right'][n];
      positions[line] = insertContact(i, n + 1);
    }
    first += count;
  }
  fill('STECS grip', grip, offset);
  return out;
}
