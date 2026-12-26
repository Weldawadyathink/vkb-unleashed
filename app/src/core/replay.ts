import { CAPTURE_LIMIT, ReportMonitor } from './input';
import { MAX_RECORDS, reportFormats, Tester, type ReportFormat } from './tester';

const HEADER = 'VKB Unleashed input 1 ';
const USB = 'time_ms,report_id,hex_data';
const WORKSPACE = 'time_ms,report_id,length,hex_data';
const GAME = 'time_ms,source,axes,button_levels';
const EXACT = GAME + ',pressed';
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_DESCRIPTOR = 1024 * 1024;
const badDescriptor = () => new Error('Invalid USB input descriptor. Use the JSON exported with this capture.');

type UsbSample = { time: number; id: number; bytes: Uint8Array };
type GameSample = { time: number; axes: number[]; levels: number[]; pressed?: string };
export type Capture = {
  frames: (UsbSample | GameSample)[];
  formats: ReportFormat[];
  source: 'USB' | 'Gamepad';
  workspace: boolean;
  note?: string;
};

/** Include only input layouts in portable replays. USB strings, serials, names,
 * user labels, output reports and feature reports stay on the original device. */
function inputLayout(collections: HIDCollectionInfo[]) {
  return collections.map(({ usagePage, usage, inputReports }) => ({
    usagePage, usage, inputReports: inputReports?.map(({ reportId, items }) => ({
      reportId, items: items?.map(({ reportSize, reportCount, logicalMinimum, logicalMaximum, isArray,
        isBufferedBytes, isConstant, isRange, usageMinimum, usageMaximum, usages, physicalMinimum, physicalMaximum,
        unitSystem, unitExponent, unitFactorLengthExponent, unitFactorMassExponent, unitFactorTimeExponent,
        unitFactorCurrentExponent, unitFactorTemperatureExponent, unitFactorLuminousIntensityExponent }) =>
        ({ reportSize, reportCount, logicalMinimum, logicalMaximum, isArray, isBufferedBytes, isConstant,
          isRange, usageMinimum, usageMaximum, usages, physicalMinimum, physicalMaximum, unitSystem, unitExponent,
          unitFactorLengthExponent, unitFactorMassExponent, unitFactorTimeExponent, unitFactorCurrentExponent,
          unitFactorTemperatureExponent, unitFactorLuminousIntensityExponent })),
    })),
  }));
}

export function saveReplay(t: Tester, collections?: HIDCollectionInfo[]) {
  if (!t.recording.length || t.capturing) throw new Error('Stop a non-empty capture before saving it.');
  if (t.source === 'USB' && !collections) throw badDescriptor();
  const meta = JSON.stringify({ source: t.source, collections: collections && inputLayout(collections) });
  if (meta.length > MAX_DESCRIPTOR) throw badDescriptor();
  const data = t.source === 'USB' ? t.csv() :
    [EXACT, ...t.recording.map((row, i) => row + ',' + t.pressed[i])].join('\r\n');
  return new TextEncoder().encode(HEADER + meta + '\r\n' + data);
}

function parseDescriptor(json: string, embedded: boolean) {
  if (json.length > MAX_DESCRIPTOR) throw badDescriptor();
  try {
    const parsed = JSON.parse(json);
    if (embedded && parsed?.source === 'Gamepad' && !parsed.collections) return;
    if (embedded && parsed?.source !== 'USB') throw badDescriptor();
    if (!embedded && parsed?.vendorId !== 0x231d) throw badDescriptor();
    const list: HIDCollectionInfo[] = parsed.collections;
    if (!Array.isArray(list) || list.length > 256) throw badDescriptor();
    let items = 0, reports = 0;
    for (const c of list) {
      if (![c.usagePage, c.usage].every(n => n === undefined || Number.isInteger(n)) ||
          !Array.isArray(c.inputReports ?? [])) throw badDescriptor();
      for (const r of c.inputReports ?? []) {
        if (++reports > 256 || !Number.isInteger(r.reportId ?? 0) || (r.reportId ?? 0) < 0 ||
            (r.reportId ?? 0) > 255 || !Array.isArray(r.items ?? [])) throw badDescriptor();
        for (const item of r.items ?? []) {
          if (++items > 4096 || ![item.reportSize, item.reportCount, item.logicalMinimum, item.logicalMaximum,
            item.usageMinimum, item.usageMaximum, item.physicalMinimum, item.physicalMaximum, item.unitExponent,
            item.unitFactorLengthExponent, item.unitFactorMassExponent, item.unitFactorTimeExponent,
            item.unitFactorCurrentExponent, item.unitFactorTemperatureExponent, item.unitFactorLuminousIntensityExponent]
            .every(n => n === undefined || Number.isSafeInteger(n)) ||
            item.unitSystem !== undefined && typeof item.unitSystem !== 'string' ||
            item.usages !== undefined && (!Array.isArray(item.usages) || !item.usages.every(Number.isInteger)) ||
            ![item.isRange, item.isConstant, item.isArray, item.isBufferedBytes].every(b => b === undefined || typeof b === 'boolean'))
            throw badDescriptor();
        }
      }
    }
    const formats = reportFormats(inputLayout(list));
    if (!formats.some(f => f.accessible)) throw badDescriptor();
    return formats;
  } catch { throw badDescriptor(); }
}

function rawFormat(id: number, bytes: number, workspace: boolean): ReportFormat {
  const format: ReportFormat = { id, direction: 'Input', accessible: true, fields: [], bits: bytes * 8, usage: 'Raw input' };
  // Workspace CSV has a known NJoy32 layout. Always show the full word range
  // because a recording alone cannot establish the configured resolution.
  if (workspace && id === 1 && bytes >= 32) {
    format.usage = 'NJoy32 joystick';
    for (let i = 0; i < 8; i++) format.fields.push({ kind: 'axis', name: 'Axis ' + (i + 1), low: 0,
      high: 65535, width: 16, offset: i * 16 });
    for (let i = 0; i < 128; i++) format.fields.push({ kind: 'button', name: 'Button ' + (i + 1),
      low: 0, high: 1, width: 1, offset: 128 + i });
    for (let i = 0; i < 4 && 32 + i * 2 < bytes; i++) format.fields.push({ kind: 'hat', name: 'Hat ' + (i + 1),
      low: 0, high: 7, width: 4, offset: 256 + i * 16 });
  }
  return format;
}

const integer = (s: string) => /^\d{1,4}$/.test(s) ? Number(s) : -1;
const real = (s: string) => /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN;
const invalid = (n: number) => new Error('Invalid input capture at sample ' + n + '. Check the format and time order.');
function values(s: string, max: number, low: number, n: number) {
  const result = s ? s.split(' ', max + 1).map(real) : [];
  if (result.length > max || !result.every(x => x >= low && x <= 1)) throw invalid(n);
  return result;
}

const lines = function* (text: string): Generator<string, undefined> {
  let start = 0;
  while (start < text.length) {
    const index = text.indexOf('\n', start);
    const stop = index < 0 ? text.length : index;
    yield text.slice(start, stop > start && text[stop - 1] === '\r' ? stop - 1 : stop);
    start = stop + 1;
  }
};

export function parseCapture(text: string, descriptor?: string): Capture {
  if (text.length > MAX_BYTES) throw new Error('Input capture exceeds 64 MiB.');
  const iter = lines(text);
  let head = iter.next().value?.replace(/^\uFEFF/, '');
  const embedded = head?.startsWith(HEADER);
  let formats: ReportFormat[] | undefined;
  if (embedded) {
    if (descriptor !== undefined) throw new Error('A replay already includes its layout. Open it by itself.');
    formats = parseDescriptor(head!.slice(HEADER.length), true);
    head = iter.next().value;
  } else if (descriptor !== undefined) formats = parseDescriptor(descriptor, false);
  const game = head === GAME || head === EXACT, workspace = head === WORKSPACE;
  if (!game && !workspace && head !== USB) throw new Error('Choose a VKB Unleashed replay or input capture CSV.');
  if (game && formats || embedded && (workspace || game !== !formats))
    throw new Error('The selected layout and recording type do not match.');
  const frames: Capture['frames'] = [];
  const lengths = new Map<number, number>();
  let start = 0;
  for (const row of iter) {
    const n = frames.length + 1;
    if (n > (workspace ? CAPTURE_LIMIT : MAX_RECORDS) || row.length > 12288) throw invalid(n);
    const cols = row.split(',', 6);
    if (cols.length !== (head === USB ? 3 : head === EXACT ? 5 : 4)) throw invalid(n);
    const clock = real(cols[0]);
    if (n === 1) start = clock;
    const time = clock - start;
    if (!(clock >= 0 && clock < Number.MAX_SAFE_INTEGER && time >= (frames[n - 2]?.time ?? 0))) throw invalid(n);
    if (game) {
      const axes = values(cols[2], 32, -1, n), levels = values(cols[3], 256, 0, n);
      const first = frames[0] as GameSample | undefined;
      if (cols[1] !== 'Gamepad' || !(axes.length + levels.length) ||
          first && (axes.length !== first.axes.length || levels.length !== first.levels.length) ||
          head === EXACT && (cols[4].length !== levels.length || /[^01]/.test(cols[4]))) throw invalid(n);
      frames.push({ time, axes, levels, pressed: cols[4] });
    } else {
      const id = integer(cols[1]), data = cols[workspace ? 3 : 2];
      if (id < 0 || id > 255 || data.length > 3071 || !/^[\da-f]{2}(?: [\da-f]{2})*$/i.test(data)) throw invalid(n);
      const length = (data.length + 1) / 3;
      if (workspace && (length !== integer(cols[2]) || (id === 1 && length < 32) || (id === 12 && length < 16))) throw invalid(n);
      const bytes = new Uint8Array(length);
      for (let i = 0; i < length; i++) bytes[i] = parseInt(data.slice(3 * i, 3 * i + 2), 16);
      lengths.set(id, Math.min(length, lengths.get(id) ?? Infinity));
      frames.push({ time, id, bytes });
    }
  }
  if (!frames.length) throw new Error('The recording contains no input samples.');
  let extraReports = false;
  if (formats) for (const [id, length] of lengths) {
    const matches = formats.filter(f => f.id === id);
    // The editor may also record vendor service reports absent from an
    // input-only layout. Never infer their HID fields from a joystick report.
    if (workspace && lengths.has(1) && id !== 1 && !matches.length) {
      extraReports = true;
      continue;
    }
    if (matches.length !== 1 || !matches[0].accessible || matches[0].bits > length * 8)
      throw new Error('The USB input descriptor does not match report ' + id + '. Choose the matching JSON file.');
  }
  const note = head === GAME ? 'Gamepad CSV stores levels only. Playback treats 50% or higher as a press.' :
    extraReports ? 'Additional reports missing from the USB descriptor are available in the input monitor.' :
    formats ? undefined : workspace ? 'Input monitor recording. Axes use the full 16-bit word range. Hats assume eight directions. Add the matching descriptor JSON for other ranges.' :
    game ? undefined : 'Raw USB input. To decode the controls, select the CSV together with its exported USB descriptor JSON.';
  return { frames, workspace, formats: formats ?? Array.from(lengths, ([id, length]) => rawFormat(id, length, workspace)),
    source: game ? 'Gamepad' : 'USB', note };
}

export async function openCapture(files: File[]) {
  const descriptor = files.find(f => /\.json$/i.test(f.name));
  const recording = files.filter(f => f !== descriptor);
  if (recording.length !== 1 || !/\.(csv|vkbtest)$/i.test(recording[0].name))
    throw new Error('Choose one replay or CSV and optionally one matching USB descriptor JSON.');
  if ((descriptor?.size ?? 0) > MAX_DESCRIPTOR || recording[0].size > MAX_BYTES)
    throw new Error('The capture or descriptor exceeds the file size limit.');
  const [text, json] = await Promise.all([recording[0].text(), descriptor?.text()]);
  return { name: recording[0].name, capture: parseCapture(text, json) };
}

/** Reconstruct input state using the same readers as live inputs. No USB or
 * output transport is accepted here. Seeking backward restarts the history. */
export class ReplayCursor {
  index = -1;
  readonly duration: number;
  readonly last: number;
  reader!: Tester;
  monitor?: ReportMonitor;
  private readonly buttons: { pressed: boolean; value: number }[];
  constructor(readonly capture: Capture) {
    this.last = capture.frames.length - 1;
    if (this.last < 0) throw new Error('Empty recording.');
    this.duration = capture.frames[this.last].time;
    const first = capture.frames[0];
    this.buttons = Array.from({ length: 'levels' in first ? first.levels.length : 0 }, () => ({ pressed: false, value: 0 }));
    this.reset();
    this.advance(0);
  }
  get time() { return this.capture.frames[this.index].time; }
  private reset() {
    this.index = -1;
    const first = this.capture.frames[0];
    this.reader = new Tester(this.capture.source, this.capture.formats, 'axes' in first ?
      { axes: first.axes, buttons: this.buttons } : undefined);
    if (this.capture.workspace) this.monitor = new ReportMonitor(this.capture.formats);
  }

  /** Bounded batches keep a long seek interruptible even in a busy recording. */
  advance(to: number, limit = 256) {
    if (!Number.isInteger(to) || to < 0 || to > this.last || !Number.isInteger(limit) || limit < 1)
      throw new Error('Invalid replay position.');
    if (to < this.index) this.reset();
    const stop = Math.min(this.index + limit, to);
    while (this.index < stop) {
      const row = this.capture.frames[++this.index];
      if ('bytes' in row) {
        this.reader.usb(row.id, row.bytes, row.time);
        this.monitor?.accept(row.id, row.bytes, row.time);
      } else {
        for (let i = 0; i < this.buttons.length; i++) {
          this.buttons[i].value = row.levels[i];
          this.buttons[i].pressed = row.pressed === undefined ? row.levels[i] >= 0.5 : row.pressed[i] === '1';
        }
        this.reader.gamepad({ axes: row.axes, buttons: this.buttons }, row.time);
      }
    }
    return this.index === to;
  }

  /** The final report at a given timestamp wins. Single-step visits every row. */
  position(time: number) {
    let low = 0, high = this.last;
    while (low < high) {
      const mid = (low + high + 1) >>> 1;
      if (this.capture.frames[mid].time <= time) low = mid;
      else high = mid - 1;
    }
    return low;
  }
}
