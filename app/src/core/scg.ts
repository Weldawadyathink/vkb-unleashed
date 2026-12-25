import { extDevice } from './schema';
import { boundedIndex } from './settings';

/** Later SCG grips share the module request with STECS but use different replies.
 * Require the grip type and address to agree before interpreting the configuration. */
export function scgModule(b: Uint8Array, slot: number) {
  const at = 0x330 + 16 * boundedIndex(slot, 8);
  const address = b[at] | (b[at + 1] & 127) << 8;
  const { type, name } = extDevice(b, slot);
  const family = (type === 26 || type === 27) && (address === 0x1110 || address === 0x1111) ? 'SCG-M' as const :
    (type === 28 || type === 29) && (address === 0x1112 || address === 0x1113) ? 'SCG-U' as const : null;
  return family && { slot, family, type, name, address };
}
export type ScgModule = NonNullable<ReturnType<typeof scgModule>>;

export function scgConfiguration(grip: ScgModule, data: Uint8Array) {
  if (data.length < 8) throw new Error('Incomplete grip configuration.');
  const version = data[0] | data[1] << 8;
  if (!version || version === 65535) throw new Error('The module did not report a grip firmware version.');
  if (grip.family === 'SCG-M') {
    const flags = data[2];
    if ((flags & 0xa0) !== 0xa0) throw new Error('Unrecognized SCG-M configuration. Check the physical controls.');
    const miniStick = !!(flags & 2), thumbHat = !!(flags & 1);
    return { ...grip, family: grip.family, version, flags, miniStick, thumbHat, entries: [
      { name: 'A1', value: (miniStick ? 'Mini-stick' : '4-way hat') + ' + push' },
      { name: 'C1', value: thumbHat ? '4-way hat + push' : 'Push button' },
    ] };
  }
  // The utility displays the five insert bytes as hex IDs. A STECS type table would mislabel them.
  const entries = Array.from(data.slice(3, 8), (value, i) =>
    ({ name: 'A' + (i + 1), value: '0x' + value.toString(16).toUpperCase().padStart(2, '0') }));
  return { ...grip, family: grip.family, version, buttons: data[2], entries };
}
export type ScgConfiguration = ReturnType<typeof scgConfiguration>;

export function matchesGrip(grip: ScgModule | null, info: ScgConfiguration | undefined) {
  return !!grip && grip.slot === info?.slot && grip.type === info.type && grip.address === info.address;
}
