// WebHID top-level collections already flatten nested report items.
import { hidUsage, isAxisUsage } from './hidUsages';

type Kind = 'axis' | 'button' | 'hat';
export interface Field {
  kind: Kind;
  name: string;
  offset: number;
  width: number;
  low: number;
  high: number;
  angle?: Angle;
  relative?: boolean;
}
export type ReportFormat = {
  id: number;
  bits: number;
  usage: string;
  direction: 'Input' | 'Output' | 'Feature';
  fields: Field[];
  accessible: boolean;
};

const isPointer = (page: number, usage: number) => page === 1 && (usage === 1 || usage === 2 || usage === 6 || usage === 7);
function usageAt(item: HIDReportItem, i: number) {
  if (item.isRange) return Math.min((item.usageMinimum ?? 0) + i, item.usageMaximum ?? 0);
  const values = item.usages ?? [];
  return values[Math.min(i, values.length - 1)] ?? 0;
}

/** Keep offsets for padding and opaque data. Limit descriptor expansion even for malformed devices. */
export function reportFormats(collections: HIDCollectionInfo[]) {
  const formats: ReportFormat[] = [];
  for (const c of collections) {
    const page = c.usagePage ?? 0, usage = c.usage ?? 0;
    for (const direction of ['Input', 'Output', 'Feature'] as const) {
      const reports = direction === 'Input' ? c.inputReports : direction === 'Output' ? c.outputReports : c.featureReports;
      for (const report of reports ?? []) {
        const format: ReportFormat = { id: report.reportId ?? 0, bits: 0, direction,
          usage: hidUsage(page, usage), fields: [], accessible: direction === 'Input' &&
            ((page === 1 && [4, 5, 8].includes(usage)) || page === 2 || page >= 0xff00) };
        for (const item of report.items ?? []) {
          const width = item.reportSize ?? 0, count = item.reportCount ?? 0, offset = format.bits;
          if (!Number.isInteger(width) || width < 1 || !Number.isInteger(count) || count < 1 ||
            width * count + offset > 8192) { format.accessible = false; break; }
          format.bits += width * count;
          if (!format.accessible || item.isConstant || item.isBufferedBytes) continue;
          const low = item.logicalMinimum ?? 0, high = item.logicalMaximum ?? (width === 1 ? 1 : 0);
          for (let i = 0; i < count; i++) {
            const packed = usageAt(item, i), group = packed >>> 16, code = packed & 0xffff;
            if (isPointer(group, code) || group === 7 || group === 12) { format.accessible = false; break; }
            if (width > 32 || item.isArray || high <= low || format.fields.length >= 512) continue;
            let kind: Kind;
            if (group === 9) kind = 'button';
            else if (group === 1 && code === 0x39) kind = 'hat';
            else if (isAxisUsage(group, code)) kind = 'axis';
            else continue;
            const field: Field = { kind, name: hidUsage(group, code), width, offset: offset + i * width, low, high };
            if (item.isAbsolute === false) field.relative = true;
            if (kind === 'hat') field.angle = angleScale(item, low, high);
            format.fields.push(field);
          }
        }
        formats.push(format);
        if (formats.length >= 768) return formats;
      }
    }
  }
  return formats;
}

export function fieldValue(bytes: Uint8Array, field: Pick<Field, 'offset' | 'width' | 'low'>) {
  const { offset, width } = field;
  if (width < 1 || width > 32 || offset < 0 || offset + width > bytes.length * 8) return undefined;
  let value = 0;
  if (width === 1) value = (bytes[offset >> 3] >> (offset & 7)) & 1;
  else if (width <= 16) {
    const at = offset >> 3;
    const word = bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
    value = (word >>> (offset & 7)) & ((1 << width) - 1);
  } else {
    const at = offset >> 3;
    for (let n = at; n * 8 < offset + width; n++) value += bytes[n] * 2 ** ((n - at) * 8);
    value = Math.floor(value / (2 ** (offset & 7))) % (2 ** width);
  }
  return field.low < 0 && value >= 2 ** (width - 1) ? value - 2 ** width : value;
}

export const HAT = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'Centre'];
type Angle = { start: number; step: number };

// Only convert an unambiguous rotation. Some joystick descriptors specify a
// logical range without a physical range, or inherit the unit from an axis.
function angleScale(item: HIDReportItem, low: number, high: number): Angle | undefined {
  if (item.unitSystem !== 'english-rotation' && item.unitSystem !== 'si-rotation') return;
  if (item.unitFactorLengthExponent !== 1 || [item.unitFactorMassExponent, item.unitFactorTimeExponent,
    item.unitFactorTemperatureExponent, item.unitFactorCurrentExponent, item.unitFactorLuminousIntensityExponent]
    .some(n => (n ?? 0) !== 0)) return;
  const min = item.physicalMinimum ?? 0, max = item.physicalMaximum ?? 0;
  const exponent = item.unitExponent ?? 0;
  if (!Number.isInteger(min) || !Number.isInteger(max) || max <= min ||
      !Number.isInteger(exponent) || exponent < -8 || exponent > 7) return;
  const scale = (item.unitSystem === 'si-rotation' ? 180 / Math.PI : 1) * 10 ** exponent;
  const start = min * scale, end = max * scale;
  if (Math.abs(start) > 360 || Math.abs(end) > 360 || end - start > 360.1) return;
  return { start, step: (end - start) / (high - low) };
}

export function hatDirection(value: number, min: number, max: number, angle?: Angle) {
  if (value < min || value > max) return 8;
  if (max - min === 3 || max - min === 7) return (value - min) * (max - min === 3 ? 2 : 1);
  if (!angle) return 8;
  const degrees = angle.start + angle.step * (value - min);
  return Math.round((degrees + 360) / 45) % 8;
}

export function hatName(value: number, min: number, max: number, angle?: Angle) {
  if (value < min || value > max) return 'Centre';
  if (max - min === 3 || max - min === 7) return HAT[hatDirection(value, min, max)];
  if (!angle) return String(value);
  const degrees = +(angle.start + angle.step * (value - min)).toFixed(3);
  return degrees + '°' + (degrees === value ? '' : ' · ' + value);
}
