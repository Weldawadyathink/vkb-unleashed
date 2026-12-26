import { FRAME, REPORT_ID } from './protocol';

export type HidLayout = Pick<HIDDevice, 'vendorId' | 'productId' | 'collections'>;
export const RECORD_SIZE = 272;
export const VKB_VENDOR_ID = 0x231d;
export const LOADER_IDS = [0x0915, 0x0916];
export const BOOT_PIDS = [0x0911, 0x0912, 0x0913, ...LOADER_IDS];

export function reportBits({ items }: HIDReportInfo) {
  if (!items?.length) return;
  let bits = 0;
  for (const { reportCount: count, reportSize: size } of items) {
    if (!count || !size || !Number.isInteger(count) || !Number.isInteger(size) || count < 1 || size < 1) return;
    bits += count * size;
    if (!Number.isSafeInteger(bits)) return;
  }
  return bits;
}

type Direction = 'featureReports' | 'outputReports';

/** Top-level WebHID reports already include the fields of their children.
 * Descend only when the parent omits this ID. A matching fragment inside
 * a longer report cannot establish the size of a transfer. */
export function reportLength(collections: HIDCollectionInfo[], kind: Direction, id: number): number | 'missing' | 'incomplete' | 'duplicate' {
  let length: number | 'missing' | 'incomplete' = 'missing';
  function visit(list: HIDCollectionInfo[]): boolean {
    for (const c of list) {
      let parent = false;
      for (const report of c[kind] ?? []) {
        if (report.reportId !== id) continue;
        if (length !== 'missing') return false;
        length = reportBits(report) ?? 'incomplete';
        parent = true;
      }
      if (!parent && c.children && !visit(c.children)) return false;
    }
    return true;
  }
  return visit(collections) ? length : 'duplicate';
}

export function hasSizedReport(collections: HIDCollectionInfo[], kind: Direction, id: number, bytes: number) {
  return reportLength(collections, kind, id) === bytes * 8;
}

/** A single VKB device can expose several interfaces, including keyboards. */
export function isController(device: HidLayout): boolean {
  return device.vendorId === VKB_VENDOR_ID && !BOOT_PIDS.includes(device.productId) &&
    device.productId !== 0 && hasSizedReport(device.collections, 'featureReports', REPORT_ID, FRAME);
}

export function isLoader(device: HidLayout) {
  return device.vendorId === VKB_VENDOR_ID && LOADER_IDS.includes(device.productId) &&
    hasSizedReport(device.collections, 'featureReports', REPORT_ID, RECORD_SIZE);
}

export const reportKeys = ['inputReports', 'outputReports', 'featureReports'] as const;
export interface ReportRow {
  page: number; usage: number; kind: 'input' | 'output' | 'feature'; id: number;
  depth: number; bits?: number; items: number;
}

export function reportRows(collections: HIDCollectionInfo[]) {
  const rows: ReportRow[] = [];
  function visit(collection: HIDCollectionInfo, depth: number) {
    const page = collection.usagePage ?? 0, usage = collection.usage ?? 0;
    for (const key of reportKeys) {
      const kind = key === 'inputReports' ? 'input' : key === 'outputReports' ? 'output' : 'feature';
      for (const r of collection[key] ?? []) rows.push({
        page, usage, kind, id: r.reportId ?? 0, depth, bits: reportBits(r), items: r.items?.length ?? 0,
      });
    }
    collection.children?.forEach(child => visit(child, depth + 1));
  }
  collections.forEach(c => visit(c, 0));
  return rows;
}
