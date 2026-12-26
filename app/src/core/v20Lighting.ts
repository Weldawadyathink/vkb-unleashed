import { NG_PAIR, NG_RECORD } from './block';
import { eventSettingsAt, setRgb } from './lighting';
import { LED_EVENT_SIZE, ledEventAt, setBits } from './schema';
import { boundedIndex } from './settings';

export const ngLights = {
  controller: { count: 32, at: 0x10e, label: 'Shared lighting' },
  profile: { count: 20, at: NG_RECORD + 0x3f8, label: 'Profile lighting' },
};
export type NgLightTable = keyof typeof ngLights;

/** UI list key only. Never encode this as an LED input on the device. */
export function ngLightLink(id: number) {
  const split = ngLights.controller.count;
  boundedIndex(id, split + ngLights.profile.count);
  const table: NgLightTable = id < split ? 'controller' : 'profile';
  const index = id < split ? id : id - split;
  return { table, index, label: (id < split ? 'Shared rule ' : 'Profile rule ') + (index + 1) };
}

export function ngLightAt(b: Uint8Array, table: NgLightTable, index: number) {
  if (b.length !== NG_PAIR || !Object.hasOwn(ngLights, table)) throw new Error('Select a V20 lighting table.');
  const { count, at } = ngLights[table];
  return at + boundedIndex(index, count) * LED_EVENT_SIZE;
}

export const ngLight = (b: Uint8Array, table: NgLightTable, i: number) => ledEventAt(b, i, ngLightAt(b, table, i));
export const ngLightSettings = (b: Uint8Array, table: NgLightTable, i: number) =>
  eventSettingsAt(b, ngLightAt(b, table, i), 32);

export function createNgLight(b: Uint8Array, table: NgLightTable, i: number, clone?: number) {
  const rule = ngLight(b, table, i);
  if (!rule.empty) throw new Error('Choose an empty V20 lighting rule.');
  if (clone !== undefined) {
    const source = ngLight(b, table, clone);
    if (source.empty) throw new Error('Create the original rule first.');
    b.copyWithin(rule.at, source.at, source.at + LED_EVENT_SIZE);
    return;
  }
  b[rule.at + 3] = 1; // Always
  setBits(b, rule.at, 18, 3, 1);
  setRgb(b, rule.at, 0, [3, 3, 3]);
  setRgb(b, rule.at, 9, [3, 3, 3]);
}

/** Swap adjacent entries inside a single table. V20 LED inputs to Boolean
 * records have no confirmed table offset. They keep their numeric references. */
export function moveNgLight(b: Uint8Array, table: NgLightTable, from: number, to: number) {
  const source = ngLight(b, table, from), target = ngLightAt(b, table, to);
  if (source.empty || Math.abs(from - to) !== 1) throw new Error('Move a populated rule by one position.');
  const saved = b.slice(source.at, source.at + LED_EVENT_SIZE);
  b.copyWithin(source.at, target, target + LED_EVENT_SIZE);
  b.set(saved, target);
}
