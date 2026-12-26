import { BOOT_PIDS, hasSizedReport, isController, isLoader, LOADER_IDS, RECORD_SIZE, reportKeys, reportLength, reportRows, VKB_VENDOR_ID, type HidLayout } from './hidLayout';
import { LINK_BYTES, LINK_ID } from './link';
import { FRAME, REPORT_ID } from './protocol';

export const MAX_DESCRIPTOR_FILE = 1024 * 1024;
const flags = ['isAbsolute', 'isArray', 'isBufferedBytes', 'isConstant', 'isLinear', 'isRange',
  'isVolatile', 'hasNull', 'hasPreferredState', 'wrap'] as const;
const unsigned = ['reportCount', 'reportSize', 'usageMinimum', 'usageMaximum'] as const;
const signed = ['logicalMinimum', 'logicalMaximum', 'physicalMinimum', 'physicalMaximum', 'unitExponent',
  'unitFactorLengthExponent', 'unitFactorMassExponent', 'unitFactorTimeExponent', 'unitFactorTemperatureExponent',
  'unitFactorCurrentExponent', 'unitFactorLuminousIntensityExponent'] as const;
const systems: HIDUnitSystem[] = ['none', 'si-linear', 'si-rotation', 'english-linear', 'english-rotation', 'vendor-defined', 'reserved'];

function invalid(): never { throw new Error('Invalid USB descriptor. Choose a VKB interface JSON export.'); }
function object(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}
function list(value: unknown) {
  if (!Array.isArray(value)) return invalid();
  return value as unknown[];
}
function integer(v: unknown, max = 0xffffffff, min = 0) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) return invalid();
  return v;
}

/** Project both older files and live WebHID descriptors onto the same layout.
 * Never copy device or item strings, identifiers other than VID/PID, cached
 * summaries, or extra properties attached to the device object. */
export function descriptorLayout(value: unknown): HidLayout {
  const root = object(value);
  if (root.vendorId !== VKB_VENDOR_ID) throw new Error('Expected a VKB USB descriptor with vendor ID 231D.');
  const productId = integer(root.productId, 65535);
  let collections = 0, reports = 0, items = 0, usages = 0;
  function item(data: unknown): HIDReportItem {
    if (++items > 4096) return invalid();
    const source = object(data), result: HIDReportItem = {};
    for (const key of unsigned) if (source[key] !== undefined) result[key] = integer(source[key]);
    for (const key of signed) if (source[key] !== undefined) result[key] = integer(source[key], 0xffffffff, -0x80000000);
    for (const key of flags) {
      const flag = source[key];
      if (flag !== undefined) result[key] = typeof flag === 'boolean' ? flag : invalid();
    }
    if (source.usages !== undefined) {
      const ids = list(source.usages);
      if ((usages += ids.length) > 32768) return invalid();
      result.usages = ids.map(id => integer(id));
    }
    const system = systems.find(s => s === source.unitSystem);
    if (system) result.unitSystem = system;
    return result;
  }
  function report(data: unknown): HIDReportInfo {
    if (++reports > 512) return invalid();
    const source = object(data);
    return { reportId: source.reportId === undefined ? 0 : integer(source.reportId, 255),
      items: source.items === undefined ? [] : list(source.items).map(item) };
  }
  function collection(data: unknown, depth: number): HIDCollectionInfo {
    if (depth > 16 || ++collections > 256) return invalid();
    const source = object(data), result: HIDCollectionInfo = {};
    for (const key of ['usagePage', 'usage', 'type'] as const) {
      if (source[key] !== undefined) result[key] = integer(source[key], key === 'type' ? 255 : 65535);
    }
    for (const key of reportKeys) if (source[key] !== undefined) result[key] = list(source[key]).map(report);
    if (source.children !== undefined) result.children = list(source.children).map(c => collection(c, depth + 1));
    return result;
  }
  return { vendorId: VKB_VENDOR_ID, productId, collections: list(root.collections).map(c => collection(c, 1)) };
}

export function loadDescriptor(json: string) {
  if (json.length > MAX_DESCRIPTOR_FILE) throw new Error('Choose a descriptor of 1 MiB or less.');
  let data: unknown;
  try { data = JSON.parse(json); } catch { return invalid(); }
  return descriptorLayout(data);
}

export function saveDescriptor(device: HidLayout) {
  const layout = descriptorLayout(device);
  const bytes = new TextEncoder().encode(JSON.stringify(layout));
  if (bytes.length > MAX_DESCRIPTOR_FILE) throw new Error('This USB descriptor is too large to export.');
  return bytes;
}

export function describeInterface(device: HidLayout) {
  const rows = reportRows(device.collections);
  const boot = BOOT_PIDS.includes(device.productId);
  const expected = boot ? RECORD_SIZE : FRAME;
  const link = !boot && hasSizedReport(device.collections, 'outputReports', LINK_ID, LINK_BYTES);
  const match = isController(device) || isLoader(device);
  const title = boot ? LOADER_IDS.includes(device.productId) ? 'Bootloader' : 'Older bootloader' :
    match ? 'Configuration' : rows.some(r => r.kind === 'input') ? 'Input interface' : 'Other interface';
  const bits = reportLength(device.collections, 'featureReports', REPORT_ID);
  let detail;
  if (boot && !LOADER_IDS.includes(device.productId)) detail = 'This older bootloader is unsupported. Use the original recovery utility.';
  else if (!device.productId) detail = 'Product ID 0000 cannot be used for configuration.';
  else if (match) detail = (boot ? 'Recovery' : 'Configuration') + ' layout matches the ' + expected + '-byte feature report 0x59.';
  else if (bits === 'missing') detail = 'No feature report 0x59. Choose another interface for ' + (boot ? 'firmware recovery.' : 'configuration.');
  else detail = 'Expected one complete ' + expected + '-byte feature report 0x59. ' +
    (bits === 'duplicate' ? 'More than one report uses this ID.' :
      bits === 'incomplete' ? 'Some fields have no usable size.' : 'Found ' + bits + ' bits instead of ' + (expected * 8) + '.');
  return { rows, title, match, link, detail };
}
