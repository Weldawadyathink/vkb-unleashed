import { firmwareWord } from './block';
import { auxiliary, auxiliaryAction, auxiliarySource, auxiliaryTarget } from './schema';
import { choice, computed, flag, setting, type Setting } from './settings';

export function axisMask(data: number, ext: number, extended: boolean) {
  return Array.from({ length: extended ? 16 : 8 }, (_, n) =>
    flag('Axis ' + (n + 1), n < 8 ? data : ext, n & 7));
}

const relative = ['Reset', 'Set to FA3', 'Set values'];
const actions = ['Reset', 'Trim +', 'Trim −', 'Auto +', 'Auto −', 'Set +', 'Set −', 'Return', 'Set 2 · signed value', 'Disable trimming'];
const multiplier = Array.from({ length: 11 }, (_, i) => '×' + (1 << i));
const custom = ['Custom', ...multiplier.slice(1)];

// TForm10::cmb_REL_AX_FChange. A pair of absolute positions reuses the bytes
// that hold a 16-bit axis mask in the two standard modes.
export function relativeFields(b: Uint8Array, at: number, ext: number, extended: boolean) {
  const data = at + 1;
  const mode = (d: Uint8Array) => !(d[at] & 1) ? 0 : extended && (d[ext + 1] & 128) ? 2 : 1;
  const fields: Setting[] = [computed('Relative action', mode, (d, value) => {
    const before = mode(d);
    if (value === before) return;
    d[at] = 0x2c + +(value !== 0);
    if (extended && (before === 2 || value === 2)) {
      d[data] = 0; d[ext] = 0; d[ext + 1] = value === 2 ? 128 : 0;
    } else if (extended) d[ext + 1] &= 127;
  }, { choices: extended ? relative : relative.slice(0, 2), hint: extended ? 'Switching between a mask and set values clears the previous targets.' : undefined })];
  if (mode(b) === 2) {
    fields.push(setting('First axis', data, 0, 4, { offset: 1 }),
      setting('First value (%)', ext, 0, 7, { max: 100 }),
      setting('Second axis', data, 4, 4, { hint: '0 disables the second target' }));
    if (b[data] >> 4) fields.push(setting('Second value (%)', ext + 1, 0, 7, { max: 100 }));
  } else fields.push(...axisMask(data, ext, extended));
  return fields;
}

// The axis bank for ordinary trim steps is in the physical record. Set +/-
// uses that bit for position and moves the bank into extension byte zero.
function trimAxis(data: number, bank: number, extended: boolean) {
  return computed('Trim axis', d => 1 + (d[data] & 7) + (extended && (d[bank] & 128) ? 8 : 0),
    (d, n) => {
      d[data] = (d[data] & 0xf8) | ((n - 1) & 7);
      if (extended) d[bank] = (d[bank] & 127) | (n > 8 ? 128 : 0);
    }, { min: 1, max: extended ? 16 : 8 });
}

const layout = (mode: number) => [0, 7, 9].includes(mode) ? 'mask' : mode < 5 ? 'step' : mode === 8 ? 'signed' : 'position';

export function trimFields(b: Uint8Array, at: number, ext: number, extended: boolean) {
  const data = at + 1;
  const off = extended && firmwareWord(b) > 0x219d;
  const incremental = extended && firmwareWord(b) >= 0x2176;
  const read = (d: Uint8Array) => {
    const sub = d[at] & 7;
    if (extended && (d[ext + 1] & 128)) {
      if (sub === 5) return 8;
      if (off && !sub) return 9;
    }
    return sub;
  };
  const fields: Setting[] = [computed('Trimmer action', read, (d, value) => {
    const before = read(d);
    if (before === value) return;
    d[at] = 0x30 | (value === 8 ? 5 : value === 9 ? 0 : value);
    if (layout(before) !== layout(value)) {
      d[data] = 0;
      if (extended) d[ext] = 0;
    }
    if (extended) {
      d[ext + 1] = (d[ext + 1] & 127) | (value >= 8 ? 128 : 0);
      if (incremental && (value === 8 || before === 8)) d[ext + 1] &= ~64;
    }
  }, { choices: actions.slice(0, off ? 10 : extended ? 9 : 8),
    hint: 'Changing to a different kind of trim clears incompatible axis and value fields.' })];
  switch (layout(read(b))) {
    case 'step':
      fields.push(trimAxis(data, data, extended), choice('Trim multiplier', data, 3, 4, extended ? custom : multiplier));
      if (extended && !(b[data] & 0x78)) fields.push(setting('Custom multiplier', ext, 0, 8, { offset: 1 }));
      break;
    case 'position':
      fields.push(trimAxis(data, ext, extended), setting('Set position (%)', data, 3, 5, { scale: 5, max: 100 }));
      break;
    case 'signed':
      fields.push(setting('Trim axis', data, 0, 4, { offset: 1 }),
        setting('Signed position (%)', ext, 0, 8, { signed: true, min: -100, max: 100 }));
      if (incremental) fields.push(flag('Incremental', ext + 1, 6));
      break;
    case 'mask': fields.push(...axisMask(data, ext, extended));
  }
  return fields;
}

export function auxiliaryFields(b: Uint8Array, at: number, ext: number, extended: boolean) {
  const data = at + 1, max = extended ? 16 : 8, fw = firmwareWord(b);
  const attenuation = extended && fw >= 0x2209;
  const driven = attenuation && fw >= 0x2225;
  const source = (d: Uint8Array) => auxiliarySource(d[data], extended ? d[ext] : 0);
  const target = (d: Uint8Array) => auxiliaryTarget(d[data], extended ? d[ext] : 0);
  const setTarget = (d: Uint8Array, n: number) => {
    d[data] = (d[data] & 0xf8) | ((n - 1) & 7);
    if (extended) d[ext] = (d[ext] & ~64) | (n > 8 ? 64 : 0);
  };
  const action = (d: Uint8Array) => auxiliaryAction(d[at], d[data], extended ? d[ext] : 0);
  const mode = action(b);
  const fields: Setting[] = [computed('AUX action', action, (d, value) => {
    const old = action(d);
    if (value === old) return;
    d[at] = (d[at] & 0xfc) | [0, 1, 2, 3, 2, 3, 2, 0][value];
    d[data] = (d[data] & 127) | (value >= 4 && value <= 6 ? 128 : 0);
    if (value === 5 || value === 7) d[data] &= ~64;
    if (extended) {
      d[ext] &= ~1;
      if (value === 7 || old === 7) {
        // The attenuation byte and the free second pair share storage.
        d[ext] &= ~0x12;
        d[ext + 1] = 0;
      }
      if (value === 7) d[ext] |= 1;
    }
    if (value === 6) {
      setTarget(d, source(d));
      if (extended && (d[ext] & 16) && (d[data] & 64)) d[ext + 1] = (d[ext + 1] >> 4) * 17;
    }
    if (value === 4 && target(d) === source(d)) setTarget(d, (source(d) % max) + 1);
  }, { choices: attenuation ? auxiliary : auxiliary.slice(0, 7),
    hint: mode === 4 ? 'Using the same source and target selects Switch off.' :
      mode === 6 ? 'Source and target stay linked.' :
        mode === 7 ? 'Changing the action clears attenuation and independent pair settings.' : undefined }),
  flag('Alternate action', at, 2),
  computed('Source axis', source, (d, n) => {
    d[data] = (d[data] & 0xc7) | (((n - 1) & 7) << 3);
    if (extended) d[ext] = (d[ext] & 127) | (n > 8 ? 128 : 0);
    if (mode === 6) setTarget(d, n);
  }, { min: 1, max })];
  const hasTarget = mode !== 3 && mode !== 5 && mode !== 6;
  if (hasTarget) fields.push(computed('Target axis', target, setTarget, { min: 1, max }));
  if (mode !== 5 && mode !== 7) fields.push(setting('Axis count', data, 6, 1, { offset: 1 }));
  if (extended) fields.push(flag('Synchronize', ext, 5));
  if (mode === 7 && attenuation) {
    if (driven) fields.push(computed('Attenuation mode', d => (d[ext] >> 1) & 1, (d, value) => {
      if (value !== ((d[ext] >> 1) & 1)) d[ext + 1] &= 128;
      d[ext] = (d[ext] & ~2) | (value << 1);
    }, { choices: ['Static', 'By logical axis'] }));
    if (driven && (b[ext] & 2)) fields.push(setting('Controlling logical axis', ext + 1, 0, 4, { offset: 1 }));
    else fields.push(setting('Attenuation (%)', ext + 1, 0, driven ? 7 : 8, { max: 100 }));
    if (driven) fields.push(flag('Centre attenuation', ext + 1, 7));
  } else if (extended && mode !== 7 && mode !== 5 && fw >= 0x2170 && (b[data] & 64)) {
    fields.push(computed('Independent second pair', d => (d[ext] >> 4) & 1, (d, value) => {
      d[ext] = (d[ext] & ~16) | (value << 4);
      if (mode === 6 && value) d[ext + 1] = (d[ext + 1] >> 4) * 17;
    }, { toggle: true }));
    if (b[ext] & 16) {
      if (mode === 6) fields.push(computed('Source axis 2', d => (d[ext + 1] >> 4) + 1,
        (d, n) => { d[ext + 1] = (n - 1) * 17; }, { min: 1, max: 16 }));
      else fields.push(setting('Source axis 2', ext + 1, 4, 4, { offset: 1 }));
      if (hasTarget) fields.push(setting('Target axis 2', ext + 1, 0, 4, { offset: 1 }));
    }
  }
  return fields;
}
