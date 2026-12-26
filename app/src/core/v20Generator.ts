import { choice, flag, setting } from './settings';
import { ngContact, ngLayer } from './v20';
import { ngFunction, ngProtected } from './v20Buttons';

// In an NG axis generator the matching virtual record holds the bias,
// phase and period. It is never a second independent assignment.
export function generatorStatus(b: Uint8Array, line: number) {
  const kind = ngFunction(b, 'contact', line);
  if (kind === 'genF') return 'generator';
  return ngProtected(kind) || ngProtected(ngFunction(b, 'layer', line)) ? 'blocked' : 'available';
}

function ensureGenerator(b: Uint8Array, line: number) {
  if (generatorStatus(b, line) !== 'generator') throw new Error('Choose a V20 axis generator.');
}

export function createGenerator(b: Uint8Array, line: number) {
  if (generatorStatus(b, line) !== 'available') throw new Error('This line already uses shared storage.');
  b.set([0x20, 0, 0], ngContact(line));
  b.set([0, 0, 2], ngLayer(line));
}

export function removeGenerator(b: Uint8Array, line: number) {
  ensureGenerator(b, line);
  b.set([0xfb, line, line], ngContact(line));
  b.set([0xf8, line, line], ngLayer(line));
}

export function restoreGenerator(b: Uint8Array, line: number, original: Uint8Array) {
  if (generatorStatus(b, line) === 'blocked' || generatorStatus(original, line) === 'blocked')
    throw new Error('Cannot replace an unrelated shared record.');
  for (const at of [ngContact(line), ngLayer(line)]) b.set(original.subarray(at, at + 3), at);
}

export function generatorFields(b: Uint8Array, line: number) {
  ensureGenerator(b, line);
  const p = ngContact(line), v = ngLayer(line);
  return [
    choice('Waveform', p, 0, 3, ['Constant', 'Square', 'Sine', 'Triangle', 'Noise']),
    setting('Output axis', p + 1, 7, 5, { offset: 1 }),
    setting('Amplitude (%)', p + 1, 0, 7, { max: 100 }),
    setting('Bias (%)', v, 0, 8, { signed: true, min: -100, max: 100 }),
    setting('Phase (°)', v + 1, 0, 9, { max: 360 }),
    setting('Period', v + 2, 1, 7, { min: 1 }),
    choice('Period multiplier', p + 2, 4, 1, ['1×', '10×']),
    setting('EF', p + 2, 5, 2),
    flag('Alternate action', p + 2, 7),
  ].map(f => ({ ...f, write(d: Uint8Array, n: number) {
    ensureGenerator(d, line);
    f.write(d, n);
  } }));
}
