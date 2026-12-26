import { getBits, setBits, type Confidence } from './schema';

type Format = {
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  conf?: Confidence;
  choices?: readonly string[] | Record<number, string>;
  toggle?: boolean;
  key?: string;
  /** A valid prefix may change the editor layout or the meaning of later digits. */
  commitOnBlur?: boolean;
};
export interface Setting extends Format {
  label: string;
  read: (b: Uint8Array) => number;
  write: (b: Uint8Array, value: number) => void;
}

export function supportedValue(def: Format, n: number) {
  const step = def.step ?? 1, multiple = (n - (def.min ?? 0)) / step;
  return Number.isFinite(n) && n >= (def.min ?? 0) && n <= (def.max ?? Infinity) &&
    Math.abs(multiple - Math.round(multiple)) <= 1e-7 &&
    (!def.choices || Object.hasOwn(def.choices, n)) && (!def.toggle || n === 0 || n === 1);
}

export function validateValue(def: Format, n: number) {
  if (!supportedValue(def, n)) throw new RangeError('Value is outside the supported range.');
}

/** A non-contiguous or special encoding, validated with the same rules as a plain field. */
export function computed(label: string, read: Setting['read'], write: Setting['write'], format: Format): Setting {
  return { label, read, ...format, write: (b, n) => { validateValue(format, n); write(b, n); } };
}

type Options = Format & { offset?: number; signed?: boolean; scale?: number };
export function setting(label: string, at: number, bit: number, width: number, options: Options = {}): Setting {
  const { offset = 0, scale = 1, signed } = options;
  const size = 2 ** width;
  const read = (b: Uint8Array) => {
    const value = getBits(b, at, bit, width);
    return +(((signed && value >= size / 2 ? value - size : value) + offset) * scale).toFixed(8);
  };
  const write = (b: Uint8Array, n: number) => {
    const value = Math.round(n / scale - offset);
    if (value < (signed ? -size / 2 : 0) || value >= (signed ? size / 2 : size)) throw new RangeError('Setting would overflow.');
    setBits(b, at, bit, width, value < 0 ? value + size : value);
  };
  return computed(label, read, write, {
    step: scale, key: [at, bit, width].join('/'),
    min: ((signed ? -size / 2 : 0) + offset) * scale,
    max: ((signed ? size / 2 : size) - 1 + offset) * scale,
    ...options,
  });
}

export const flag = (label: string, at: number, bit: number, options: Format = {}) =>
  setting(label, at, bit, 1, { ...options, toggle: true });

export const choice = (label: string, at: number, bit: number, width: number, choices: NonNullable<Format['choices']>, options: Format = {}) =>
  setting(label, at, bit, width, { ...options, choices });

export const verified = { conf: 'verified' as const };

/** Some records store a complete byte minus one *after* packing its bit fields. */
export function packed(label: string, at: number, bit: number, width: number, options: Options = {}) {
  const def = setting(label, 0, bit, width, options);
  const value = (b: Uint8Array) => new Uint8Array([b[boundedIndex(at, b.length)] + 1]);
  return { ...def, key: 'p/' + at + '/' + bit, read: (b: Uint8Array) => def.read(value(b)),
    write: (b: Uint8Array, n: number) => {
      const v = value(b);
      def.write(v, n);
      b[at] = v[0] - 1;
    } };
}

export function boundedIndex(index: number, count: number) {
  if (!Number.isInteger(index) || index < 0 || index >= count) throw new RangeError('Select an item from 1 to ' + count + '.');
  return index;
}
