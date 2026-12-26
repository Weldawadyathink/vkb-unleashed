import { firmwareWord, typeId } from './block';
import { logicBase, LOGIC_COUNT } from './logic';
import { LED_EVENT_SIZE } from './schema';
import { boundedIndex } from './settings';
import { checkPair, ngContact, ngLayer, ngOutput } from './v20';
import { ngWritePlan } from './v20Areas';
import { ngFunction, type NgTable } from './v20Buttons';
import { ngLightAt, ngLights, type NgLightTable } from './v20Lighting';

export const ngCopyLabels = {
  contact: 'Physical', layer: 'Virtual', output: 'Logical', all: 'All three layers',
  logic: 'Boolean', controller: 'Shared lighting', profile: 'Profile lighting',
};
export type NgCopyArea = NgTable | 'output' | 'all' | 'logic' | NgLightTable;

export const ngCopyCount = (area: NgCopyArea) => area === 'logic' ? LOGIC_COUNT :
  area === 'controller' || area === 'profile' ? ngLights[area].count : 128;

function checkRange(b: Uint8Array, area: NgCopyArea, first: number, last: number) {
  checkPair(b);
  if (!Object.hasOwn(ngCopyLabels, area)) throw new Error('Unknown V20 clipboard area.');
  const count = ngCopyCount(area);
  boundedIndex(first, count);
  if (!Number.isInteger(last) || first > last || last >= count)
    throw new Error('Choose a range starting at the selected position and ending by ' + count + '.');
  if (area !== 'contact' && area !== 'layer' && area !== 'all') return;
  for (let i = first; i <= last; i++) {
    const contact = ngFunction(b, 'contact', i);
    if (contact === 'genF' && area !== 'all')
      throw new Error('Axis generators share physical and virtual data. Choose all three layers.');
    if (area === 'layer') continue;
    if (contact === 'continuation' || contact === 'encoder' && (i === last || i & 1))
      throw new Error('Include both encoder contacts, starting on an odd line.');
    if (contact === 'encoder') i++;
  }
}

export function ngCopyRange(b: Uint8Array, area: NgCopyArea, index: number): [number, number] {
  if (area === 'contact' || area === 'all') {
    const contact = ngFunction(b, 'contact', index);
    if (contact === 'continuation') return [index - 1, index];
    if (contact === 'encoder' && !(index & 1)) return [index, index + 1];
  }
  return [index, index];
}

// Store only the selected rows. Never retain another profile, USB identity,
// permissions, or a closure over the controller in an offline clipboard.
function spans(b: Uint8Array, area: NgCopyArea, first: number, count: number) {
  const span = (start: number, width: number) => ({ start, size: count * width });
  switch (area) {
    case 'contact': return [span(ngContact(first), 3)];
    case 'layer': return [span(ngLayer(first), 3)];
    case 'output': return [span(ngOutput(first), 2)];
    case 'all': return [span(ngContact(first), 3), span(ngLayer(first), 3), span(ngOutput(first), 2)];
    case 'logic': return [span(logicBase(first, b), 8)];
    case 'controller': case 'profile': return [span(ngLightAt(b, area, first), LED_EVENT_SIZE)];
  }
}

export type NgRecordCopy = ReturnType<typeof copyNgRecords>;

export function copyNgRecords(b: Uint8Array, area: NgCopyArea, first: number, last: number) {
  checkRange(b, area, first, last);
  const count = last - first + 1;
  const parts = spans(b, area, first, count).map(({ start, size }) => b.slice(start, start + size));
  if (area === 'logic') for (let i = 7; i < parts[0].length; i += 8) parts[0][i] &= 63;
  return { area, count, parts, firmware: firmwareWord(b), type: typeId(b) };
}

export function pasteNgRecords(b: Uint8Array, copy: NgRecordCopy, area: NgCopyArea, first: number) {
  const light = (k: NgCopyArea) => k === 'controller' || k === 'profile';
  if (area !== copy.area && !(light(area) && light(copy.area))) throw new Error('Choose the copied table or layers.');
  const end = first + copy.count - 1;
  checkRange(b, area, first, end);
  if (copy.firmware !== firmwareWord(b) || copy.type !== typeId(b))
    throw new Error('Choose a V20 file with the same controller type and firmware.');
  const dest = spans(b, area, first, copy.count);
  if (dest.length !== copy.parts.length || dest.some(({ size }, i) => size !== copy.parts[i].length))
    throw new Error('The copied records are incomplete.');
  const next = b.slice();
  dest.forEach(({ start, size }, i) => {
    next.set(copy.parts[i], start);
    if (area === 'logic') for (let k = start + 7; k < start + size; k += 8)
      next[k] = (next[k] & 63) | (b[k] & 192);
  });
  // An aligned source can still produce a broken encoder at the destination.
  checkRange(next, area, first, end);
  if (next.every((v, i) => v === b[i])) throw new Error('The destination already matches the copy.');
  ngWritePlan(b, next);
  return next;
}
