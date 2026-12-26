import { zoneInfo } from './axes';
import { BLOCK_SIZE, CLASSIC_SIZE, firmwareWord, hatCount } from './block';
import { gripLines } from './grip';
import { inlineFields } from './inlineLogic';
import { boundedIndex, choice, computed, flag, packed, setting, verified, type Setting } from './settings';
import { getBits, logicalEntry, physicalEntry, physicalFunction, setBits } from './schema';

// Each 2-byte physical entry has its own 2-byte extension. Encoders and the original
// inline Boolean format use a second physical entry, never the second logical output.
export const functions = {
  button: 'Button', shift: 'Shift', sub: 'SubShift', subButton: 'ButtonS · SubShift', modal: 'ButtonM · modal switch',
  buttonX: 'ButtonX · SubShift 7', hat: 'POV switch', mini: 'Mini-stick switch', miniHat: 'Micro POV switch',
  encoder: 'Encoder', inline: 'Boolean · Classic', cyclic: 'Cyclic switch', tempo: 'Tempo', toggle: 'Toggle pulse', alt: 'Alternate latch',
  radio: 'Radio group', complement: 'Complementary switch', dependent: 'Dependent button', replica: 'Replica button',
  generator: 'Pulse generator', sync: 'Synchronize', trim: 'Trimmer', fix: 'Fix axes', aux: 'AUX axes',
  curves: 'Switch curves', curve2: 'Select numbered curves', relative: 'Relative axes',
  param: 'Parametric switch', param2: 'Parametric filter', none: 'No function',
};
export type Physical = keyof typeof functions;
export const extensionEntry = (i: number) => 0x800 + boundedIndex(i, 128) * 2;
export const hasExtension = (b: Uint8Array) => b.length === BLOCK_SIZE && firmwareWord(b) >= 0x2130;
export function physicalOf(b: Uint8Array, i: number): Physical | 'unknown' | 'rotary' {
  const at = physicalEntry(boundedIndex(i, 128)), code = b[at], data = b[at + 1];
  if (code >= 128) return 'button';
  if (code < 8) return 'aux';
  if (code < 16) return 'generator';
  if (code < 24) return 'fix';
  if (code < 32) return 'cyclic';
  if (code < 40) return 'inline';
  if (code < 48) return (['sync','replica','curves','curves','relative','relative','mini','param'] as const)[code & 7];
  if (code < 56) return 'trim';
  if (code < 60) return 'hat';
  if (code === 60) return 'miniHat';
  if (code < 64) return 'unknown';
  if (code < 68) return 'buttonX';
  if (code < 72) return 'complement';
  if (code < 80) return 'shift';
  if (code < 86) return 'tempo';
  if (code < 88) return 'unknown';
  if (code === 92) return (data >> 5) === 7 ? 'alt' : 'radio';
  if (code === 93) return 'rotary';
  if (code === 94) return 'dependent';
  if (code < 96) return 'toggle';
  if (code < 104) return 'encoder';
  if (code === 104) return 'curve2';
  if (code === 106) return 'param2';
  if (code === 112) return 'sub';
  if (code > 112 && code < 120) return data & 128 ? 'modal' : 'subButton';
  if (code === 127) return 'none';
  return 'unknown';
}

export function owners(b: Uint8Array) {
  const out = new Int16Array(128);
  for (let i = 0; i < 128; i++) {
    out[i] = i;
    const code = b[physicalEntry(i)] >> 3;
    if ((code === 4 || code === 12) && i < 127) { out[i + 1] = i; i++; }
  }
  return out;
}

/** For a single lookup, walk back only while a preceding pair could own this contact.
 * A continuation byte may itself look like a pair header. */
export function physicalOwner(b: Uint8Array, i: number) {
  let start = boundedIndex(i, 128);
  while (start > 0) {
    const code = b[physicalEntry(start - 1)] >> 3;
    if (code !== 4 && code !== 12) break;
    start--;
  }
  return i - ((i - start) & 1);
}

export function assignPhysical(b: Uint8Array, i: number, kind: Physical, allowPair = false) {
  const at = physicalEntry(boundedIndex(i, 128));
  if (!Object.hasOwn(functions, kind)) throw new Error('Unknown physical function.');
  if (physicalOwner(b, i) !== i) throw new Error('Edit the preceding two-line record first.');
  if (physicalOf(b, i) === kind) return;
  const oldWide = physicalFunction(b, i).wide;
  if (kind === 'inline' || kind === 'encoder') {
    if (kind === 'inline' && b.length !== CLASSIC_SIZE) throw new Error('Use the Boolean logic table on XT and XT2.');
    if (kind === 'inline' && (i & 7) === 7) throw new Error('A Classic Boolean pair must fit in the same eight-line register.');
    if (kind === 'encoder' && (i % 2 || i >= 127)) throw new Error('Encoders need a pair beginning on an odd-numbered line.');
    if (physicalFunction(b, i + 1).wide && !oldWide) throw new Error('The next line already owns a two-line record.');
    if (!allowPair) throw new Error('Confirm replacing both physical lines first.');
  }
  const partner = i < 127 ? i + 1 : 126;
  const defaults: Record<Physical, number[]> = {
    button: [255, 127], shift: [0x49, 255], sub: [0x70, 1], subButton: [0x71, partner],
    modal: [0x71, partner | 128], buttonX: [0x40, partner], hat: [0x38, 0], mini: [0x2e, 0x80], miniHat: [0x3c, 0],
    encoder: [0x61, i, i, i], inline: [0x20, i, i, 0], cyclic: [0x19, Math.min(i, 126)], tempo: [0x50, partner], toggle: [0x5a, i],
    alt: [0x5c, 0xfe], radio: [0x5c, 0], complement: [0x44, partner], dependent: [0x5e, partner], replica: [0x29, partner],
    generator: [9, 0], sync: [0x28, 255], trim: [0x31, 0], fix: [0x10, 1], aux: [0, 8],
    curves: [0x2a, 1], curve2: [0x68, 0], relative: [0x2c, 1], param: [0x2f, 1], param2: [0x6a, 0], none: [0x7f, 255],
  };
  if (oldWide && i < 127) b.set([255, 255], at + 2);
  b.set(defaults[kind], at);
  if (hasExtension(b)) b.set([kind === 'alt' ? partner : 0, 0], extensionEntry(i));
}

export function lineChanged(b: Uint8Array, original: Uint8Array, i: number) {
  return [physicalEntry(i), logicalEntry(i), extensionEntry(i)].some(at => b[at] !== original[at] || b[at + 1] !== original[at + 1]);
}

/** Undo a line without leaving an orphaned half of a previous or new encoder. */
export function resetLine(b: Uint8Array, original: Uint8Array, i: number) {
  const old = owners(original), current = owners(b);
  let start = boundedIndex(i, 128), end = i;
  while (start > 0 && (old[start] !== start || current[start] !== start)) start--;
  while (end < 127 && (old[end + 1] === end || current[end + 1] === end)) end++;
  for (let n = start; n <= end; n++) {
    for (const at of [physicalEntry(n), extensionEntry(n)]) if (at < b.length) b.set(original.subarray(at, at + 2), at);
  }
  const output = logicalEntry(i);
  b.set(original.subarray(output, output + 2), output);
}

const multipliers = Array.from({ length: 14 }, (_, i) => '×' + (1 << i));
function encoderFields(b: Uint8Array, at: number, ext: number, extended: boolean) {
  const fields = [choice('Encoder type', at, 0, 3, ['Virtual', 'Advanced', '1/4', '2/4', '4/4'])];
  if (extended) fields.push(setting('Pulse length (ms)', ext + 1, 0, 4, { scale: 10, hint: '0 uses the global encoder pulse' }),
    choice('Pulse mode', ext + 1, 4, 2, ['Standard', 'GT1', 'GT+']),
    flag('Use multiplier table', ext, 7));
  for (let n = 0; n < 3; n++) {
    const byte = at + n + 1, name = n === 0 ? 'Normal' : 'Modifier ' + n;
    if (n && extended) fields.push(choice(name, ext, (n - 1) * 2, 2, ['Off', 'SHIFT' + n, 'Modal switch 1', 'Modal switch 2']));
    if (n && extended && !getBits(b, ext, 2 * (n - 1), 2)) continue;
    const trimmer = !!((b[byte] + 1) & 128);
    fields.push(computed(name + ' action', d => ((d[byte] + 1) >> 7) & 1,
      (d, v) => { d[byte] = v ? 127 : 0; }, { choices: ['Button pair', 'Trimmer'] }));
    if (trimmer) {
      const alt = extended && !!(b[ext] & 128);
      fields.push(packed(name + ' axis', byte, 0, alt ? 4 : 3, { offset: 1 }),
        alt ? packed(name + ' multiplier slot', byte, 4, 3, { offset: 1 }) :
          packed(name + ' multiplier', byte, 3, 4, { choices: multipliers }));
      if (extended) fields.push(flag(name + ' extended mode', ext, n + 4));
    } else fields.push(packed(name + ' first output', byte, 0, 7, { min: 1, max: 127, hint: 'Second direction uses the next line' }));
  }
  return fields;
}

export function physicalSettings(b: Uint8Array, i: number): Setting[] {
  const at = physicalEntry(i), data = at + 1, ext = extensionEntry(i);
  const sub = b[at] & 7, extended = hasExtension(b);
  const fields: Setting[] = [];
  const line = (label: string) => setting(label, data, 0, 7, { offset: 1, ...verified });
  const mask = () => {
    for (let n = 0; n < (extended ? 16 : 8); n++) fields.push(flag('Axis ' + (n + 1), n < 8 ? data : ext, n & 7));
  };
  const kind = physicalOf(b, i);
  switch (kind) {
    case 'button': return [0, 1].map(n => computed('SHIFT' + (n + 1) + ' output line', d => {
      const v = d[at + n] & 127;
      return v === 127 || v === i ? 0 : v + 1;
    }, (d, v) => { d[at + n] = (d[at + n] & 128) | (v && v !== i + 1 ? v - 1 : 127); },
    { key: 'shift/' + i + '/' + n, max: 127, hint: '0 keeps the normal assignment', ...verified }));
    case 'shift': return [
      choice('Shift layer', at, 0, 2, { 1: 'SHIFT1', 2: 'SHIFT2', 3: 'Both' }, verified),
      packed('Shift behaviour', data, 0, 2, { choices: ['Momentary', 'Alternate', 'Cyclic'], ...verified }),
      flag('Also send a button', at, 2, verified),
      packed('Shift number', data, 2, 5),
    ];
    case 'sub': return [setting('SubShift number', data, 0, 3, { min: 1, ...verified }), flag('Alternate', data, 3, verified),
      flag('Send with no Shift', data, 4), flag('Send with SHIFT1', data, 5), flag('Send with SHIFT2', data, 6), flag('Also send a button', data, 7, verified)];
    case 'subButton': case 'modal': return [
      setting(kind === 'modal' ? 'Modal switch' : 'SubShift number', at, 0, 3, { min: 1, max: kind === 'modal' ? 4 : 7 }),
      line('Alternate output line'),
    ];
    case 'buttonX': return [line('SubShift 7 output line'), flag('Use SHIFT1', at, 0), flag('Use SHIFT2', at, 1)];
    case 'hat': return [choice('POV direction', at, 0, 2, ['Up', 'Right', 'Down', 'Left'], verified),
      setting('POV number', data, 0, 2, { max: hatCount(b), offset: 1, ...verified }), setting('Virtual controller', data, 2, 2, { offset: 1 })];
    case 'mini': case 'miniHat':
      fields.push(setting('POV number', data, 0, 2, { max: hatCount(b), offset: 1 }),
        choice('Switch mode', data, 2, 3, kind === 'mini' ? ['Button', 'Cyclic', 'Tempo', 'Shift', 'SubShift', 'Tempo B'] : ['Button', 'Cyclic']));
      if (kind === 'mini') {
        fields.push(flag('Start in hat mode', data, 7), setting('Mode parameter', data, 5, 2));
        if (extended) fields.push(flag('No axes', ext, 0));
      } else fields.push(setting('Position count', data, 5, 2, { offset: 1 }));
      break;
    case 'inline': return inlineFields(b, i);
    case 'encoder': return i < 127 ? encoderFields(b, at, ext, extended) : [];
    case 'cyclic':
      fields.push(setting('Positions', at, 0, 3, { offset: 1, min: 2 }), packed('First output line', data, 0, 7, { min: 1 }),
        packed('Reversible', data, 7, 1, { toggle: true }));
      if (extended) fields.push(flag('Detent set', ext, 7));
      break;
    case 'tempo':
      fields.push(choice('Tempo mode', at, 0, 3, ['1 · pulse on hold', '2 · held output', '3', '3S', '3A', '4']));
      if (sub === 3) ['Short', 'Long', 'Double'].forEach((label, n) => fields.push(choice(label, data, 2 * n, 2, ['Off', 'S0', 'S1', 'S2'])));
      else fields.push(line('Long press line'));
      break;
    case 'toggle': return [line('Release pulse line')];
    case 'alt':
      fields.push(flag('Start on', data, 0, verified), flag('Latch instead of pulse', data, 1, verified),
        computed('Reset set', d => getBits(d, data, 2, 3) ^ 3, (d, n) => setBits(d, data, 2, 3, n ^ 3), { max: 7 }));
      if (extended && !(b[data] & 2)) fields.push(setting('Second pulse line', ext, 0, 7, { offset: 1 }));
      break;
    case 'radio': return [setting('Radio group', data, 5, 3, { min: 1, max: 7, offset: 1, ...verified }), flag('Master at startup', data, 0, verified)];
    case 'complement': return [line('Complement line'), computed('Group size', d => ((d[at] & 3) | (d[data] >> 5 & 4)) + 1,
      (d, n) => { setBits(d, at, 0, 2, (n - 1) & 3); setBits(d, data, 7, 1, (n - 1) >> 2); }, { min: 1, max: 8 })];
    case 'dependent':
      fields.push(line('Master line'));
      if (extended && firmwareWord(b) >= 0x2160) fields.push(setting('Press delay (ms)', ext, 0, 4, { scale: 10 }), setting('Release delay (ms)', ext, 4, 4, { scale: 10 }));
      break;
    case 'replica': return [line('Source line')];
    case 'generator': {
      const bits = sub === 4 || sub === 5 ? 6 : 7;
      fields.push(computed('Generator type', d => d[at] & 7, (d, n) => {
        setBits(d, at, 0, 3, n);
        const value = (d[data] + 1) & (n === 4 || n === 5 ? 63 : 127);
        d[data] = Math.max(1, value) - 1;
      }, { choices: ['G1', 'G8', 'GT', 'GT+', 'GTR', 'GTR2', 'GTE', 'GTE+'] }),
      packed('Generator value', data, 0, bits, { min: 1, hint: sub > 1 ? 'Time in units of 10 ms' : 'Pulse count or period' }));
      if (sub > 1) fields.push(packed('Multiplier', data, bits, 8 - bits, { choices: bits === 6 ? ['×1', '×10', '×100', '×1000'] : ['×1', '×10'] }));
      break;
    }
    case 'sync': return [choice('Synchronize mode', data, 7, 1, ['Set', 'Sync']), flag('Toggles', data, 0), flag('Alternate latches', data, 1),
      setting('Set number', data, 3, 2), flag('AUX axes', data, 5), flag('Boolean functions', data, 6)];
    case 'fix':
      fields.push(choice('Fixed position', at, 0, 3, ['FA0', 'FA1', 'FA1 alternate', 'FA2', 'FA2 alternate', 'FA3', 'FA3 alternate', 'Dual rate']));
      mask(); break;
    case 'curves': case 'relative': case 'param':
      if (kind === 'relative') fields.push(choice('Relative action', at, 0, 1, ['Reset', 'Set to FA3']));
      if (kind === 'curves') fields.push(flag('Alternate', at, 0));
      if (kind === 'relative' && sub === 5 && extended && (b[ext + 1] & 128)) {
        fields.push(setting('First axis', data, 0, 4, { offset: 1 }), setting('Second axis', data, 4, 4),
          setting('First value (%)', ext, 0, 7, { max: 100 }), setting('Second value (%)', ext + 1, 0, 7, { max: 100 }));
      } else mask();
      break;
    case 'curve2': case 'param2':
      fields.push(setting('Axis', data, 0, 4, { offset: 1 }), flag('Alternate', data, 7));
      if (kind === 'curve2') {
        fields.push(setting('Curve', data, 4, 3, { offset: 1 }));
        if (extended) for (let k = 0; k < 2; k++) {
          fields.push(setting('Additional axis ' + (k + 2), ext + k, 0, 4, { hint: '0 disables this assignment' }),
            setting('Curve ' + (k + 2), ext + k, 4, 3, { offset: 1 }));
        }
      } else if (extended) fields.push(setting('Filter value', ext, 0, 8));
      break;
    case 'trim':
      fields.push(choice('Trimmer action', at, 0, 3, ['Reset', 'Trim +', 'Trim −', 'Auto +', 'Auto −', 'Set +', 'Set −', 'Return']));
      if (sub > 0 && sub <= 4) {
        fields.push(computed('Trim axis', d => 1 + (d[data] & 7) + ((d[data] & 128) ? 8 : 0),
          (d, n) => { d[data] = (d[data] & 0x78) | (n - 1 & 7) | (n > 8 ? 128 : 0); }, { min: 1, max: 16 }),
        choice('Trim multiplier', data, 3, 4, multipliers));
        if (extended) fields.push(setting('Custom multiplier', ext, 0, 8, { offset: 1 }));
      } else if (sub === 5 || sub === 6) {
        fields.push(setting('Trim axis', data, 0, 3, { offset: 1 }), setting('Set position (%)', data, 3, 5, { scale: 5, max: 100 }));
        if (extended && sub === 5) fields.push(flag('Set two values', ext + 1, 7));
      } else {
        if (extended && sub === 0) fields.push(flag('Disable trimming', ext + 1, 7));
        mask();
      }
      break;
    case 'aux': {
      const axis = (label: string, shift: number, bank: number) => computed(label,
        d => 1 + getBits(d, data, shift, 3) + (extended ? getBits(d, ext, bank, 1) * 8 : 0),
        (d, n) => { setBits(d, data, shift, 3, n - 1 & 7); if (extended) setBits(d, ext, bank, 1, +(n > 8)); }, { min: 1, max: extended ? 16 : 8 });
      fields.push(choice('AUX action', at, 0, 2, ['Swap', 'Remap', 'Switch', 'Split']), flag('Alternate action', at, 2),
        axis('Source axis', 3, 7), axis('Target axis', 0, 6), setting('Axis count', data, 6, 1, { offset: 1 }), flag('Variant', data, 7));
      if (extended) {
        fields.push(flag('Synchronize', ext, 5), flag('Attenuator', ext, 0));
        if (b[ext] & 1) fields.push(setting('Attenuation (%)', ext + 1, 0, 8, { max: 100 }));
        else if ((b[data] & 64) && firmwareWord(b) >= 0x2170) {
          fields.push(flag('Independent second pair', ext, 4));
          if (b[ext] & 16) fields.push(setting('Source axis 2', ext + 1, 4, 4, { offset: 1 }), setting('Target axis 2', ext + 1, 0, 4, { offset: 1 }));
        }
      }
      break;
    }
  }
  return fields;
}

/** Lines referenced indirectly still matter even with FF FF in both main tables. Returned numbers are 1-based. */
export function referencedLines(b: Uint8Array) {
  const used = new Set<number>();
  const mark = (line: number, count = 1) => {
    for (let n = 0; n < count; n++) if (line + n >= 1 && line + n <= 128) used.add(line + n);
  };
  for (let i = 0; i < 128; i++) {
    const at = physicalEntry(i), v = b[at + 1], type = physicalOf(b, i);
    const ext = b[extensionEntry(i)];
    if (type === 'button') {
      for (const target of [b[at] & 127, v & 127]) if (target !== 127 && target !== i) mark(target + 1);
    } else if (type === 'encoder') {
      mark(i + 2);
      if (++i === 128) break;
      for (let k = 1; k <= 3; k++) {
        if (k > 1 && hasExtension(b) && !((ext >> (2 * (k - 2))) & 3)) continue;
        const target = (b[at + k] + 1) & 255;
        if (target && target < 128) mark(target, 2);
      }
    } else if (type === 'inline') {
      if (++i === 128) break;
      mark(i + 1);
      if ((b[at + 3] & 3) !== 3) mark((v & 127) + 1);
      if ((b[at + 3] & 12) !== 12) mark((b[at + 2] & 127) + 1);
    } else if (type === 'alt' && hasExtension(b) && !(v & 2)) mark((ext & 127) + 1);
    else if (type === 'cyclic') mark((v + 1) & 127, (b[at] & 7) + 1);
    else if (type === 'complement') mark((v & 127) + 1, 1 + ((b[at] & 3) | ((v >> 5) & 4)));
    else if (['subButton', 'modal', 'replica', 'dependent', 'buttonX', 'toggle', 'tempo'].includes(type)) mark((v & 127) + 1);
  }
  for (let i = 0; i < 8; i++) {
    const { first, length } = zoneInfo(b, i);
    if (length) mark(first, length);
    const module = 0x330 + i * 16;
    if (b[module + 2] & 31) mark(8 * ((b[module + 4] & 15 || 16) - 1) + 1, 8 * getBits(b, module + 4, 4, 5));
  }
  for (let i = 0; i < hatCount(b); i++) {
    const at = i < 2 ? 0x34 + 4 * i : 0x600 + 4 * (i - 2);
    const mode = (b[at + 1] >> 6) | ((b[at + 2] & 32) >> 3);
    if (mode === 1 || mode === 2) mark((b[at + 3] & 127) + 1, [4, 4, 8, 6][b[at] & 7] ?? 8);
  }
  for (const { active, line } of [...gripLines(b, 'trigger'), ...gripLines(b, 'brake')]) if (active) mark(line);
  for (let i = 0; i < 16; i++) if (getBits(b, 0x20, i, 1)) mark(1 + 8 * i, 8);
  if (b.length === CLASSIC_SIZE) return used;
  for (let i = 0; i < 30; i++) {
    const at = 0x4f0 + 8 * i;
    if (!getBits(b, at + 5, 6, 5)) continue;
    for (let j = 0; j < 3; j++) if (getBits(b, at + 4, 3 * j, 3) < 4) mark(b[at + j] + 1);
    mark(b[at + 3] + 1, getBits(b, at + 6, 3, 2) + 1);
  }
  return used;
}
