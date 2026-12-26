export type StringGroup = 'info' | 'labels';
export interface DeviceStrings { version: number; values: Record<number, string> }
export interface Capability {
  version: number;
  platform: string;
  /** Optional USB string 14 marker, for display only. */
  revision?: 'Mk2' | 'Mk3';
  /** Missing string 7 leaves support undetermined. */
  tLink?: boolean;
  generation: string;
  multi: string;
  /** VKB-Link prohibits profile activation on MD+ devices (USB string 15). */
  multiDevice?: boolean;
  status: string;
  slots?: number;
  available?: number;
  profiles: string[];
  /** High byte of each eight-digit USB profile attribute. Zero uses the supplied label. */
  profileIds: number[];
}
export const infoIndices = [7, 8, 10, 12, 13, 14, 15, 19, 20, 21, 22, 23, 24, 25, 26, 27] as const;
const clean = (s: string | undefined) => (s ?? '').slice(0, 127)
  .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim();

/** Indexed string 19 holds two hex bytes. The lower byte is the mask used by TForm20. */
export function capabilities({ values, version }: DeviceStrings): Capability {
  const mask = /^#([a-f\d]{2})([a-f\d]{2})$/i.exec(clean(values[19]));
  const profileIds: number[] = [];
  const profiles = Array.from({ length: 8 }, (_, i) => {
    const entry = clean(values[20 + i]);
    profileIds.push(/^[\da-f]{8}/i.test(entry) ? parseInt(entry.slice(0, 2), 16) : 0);
    if (!entry) return '';
    // An 8-digit hex attribute word precedes the descriptive string. Retain unrecognized text.
    return entry.replace(/^[\da-f]{8}\s*/i, '').trim();
  });
  const markers = clean(values[14]).split(/[^A-Za-z0-9]+/);
  const mk2 = markers.includes('Mk2');
  const mk3 = markers.includes('Mk3');
  const status = clean(values[10]);
  const link = clean(values[7]);
  const mode = clean(values[15]);
  const multi = clean(values[13]);
  const total = /#\d+\s*\/\s*(\d+)/.exec(multi);
  return {
    tLink: link ? /^T-Link(?:\s|$)/i.test(link) : undefined,
    revision: mk2 === mk3 ? undefined : mk2 ? 'Mk2' : 'Mk3',
    version, platform: clean(values[8]), generation: clean(values[12]), multi,
    multiDevice: /MD\+/i.test(mode) || (total && Number(total[1]) > 1) ? true : /(?:^|[^A-Z0-9])MD-(?![A-Z0-9])/i.test(mode) ? false : undefined,
    status: status.startsWith('*0') ? 'Default' : /^\*[12]/.test(status) ? 'Verified' : status,
    slots: mask ? parseInt(mask[2], 16) : undefined, available: mask ? parseInt(mask[1], 16) : undefined,
    profiles, profileIds,
  };
}

/** Labels are keyed by the number following B#, not by the USB descriptor index. */
export function buttonNames({ values }: DeviceStrings) {
  const labels = new Map<number, string>();
  for (let index = 100; index < 200; index++) {
    const match = /^B#(\d{1,3})\s+(.+)$/i.exec(clean(values[index]));
    if (!match) continue;
    const n = Number(match[1]);
    if (n >= 1 && n <= 128) labels.set(n, match[2].trim());
  }
  return labels;
}

export function utf16String(view?: DataView) {
  if (!view || view.byteLength < 2 || view.getUint8(1) !== 3) return '';
  const length = view.getUint8(0);
  if (length < 4 || length % 2 || length > view.byteLength) return '';
  return clean(new TextDecoder('utf-16le').decode(new Uint8Array(view.buffer, view.byteOffset + 2, length - 2)));
}
