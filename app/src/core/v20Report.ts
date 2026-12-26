import { firmwareText, NG_PAIR } from './block';
import { outputAt, outputNameAt } from './outputs';
import { describeSettings, differs, reportLogic, type DeviceReport } from './report';
import { radioSummary } from './schema';
import { ngAdvanced, ngAxis, ngContact, ngCurve, ngLayer, ngOutput, ngUsageIndex, ngUsageLabel, ngVirtual } from './v20';
import { ngButtonRoutes, ngFunction, ngLabel, ngRoutedOutput } from './v20Buttons';
import { ngRecordSettings } from './v20Differences';
import { ngUnitCount, ngUnitFields } from './v20Units';

// Include all overlapping unit ranges. Assigning a unique grip or physical
// name from these ranges alone would misidentify custom controllers.
function units(b: Uint8Array) {
  const contacts = Array.from({ length: 128 }, () => [] as string[]);
  const axes = Array.from({ length: 32 }, () => [] as string[]);
  for (let i = 0; i < ngUnitCount; i++) {
    const f = ngUnitFields(i);
    if (!f.type.read(b)) continue;
    const label = 'Unit ' + (i + 1);
    const start = f.button.read(b) - 1, axis = f.axis.read(b) - 1;
    const buttons = f.buttons.read(b), count = f.axes.read(b);
    for (let j = 0; j < buttons; j++) contacts[start + j]?.push(label + ' · Button ' + (j + 1));
    for (let j = 0; j < count; j++) axes[axis + j]?.push(label + ' · Axis ' + (j + 1));
  }
  return { contacts: contacts.map(list => list.join(' / ')), axes: axes.map(list => list.join(' / ')) };
}

const automatic = (b: Uint8Array, i: number) => outputNameAt(b, ngOutput(i), 'Auto · ' + (i + 1));

function buttonRows(b: Uint8Array, original: Uint8Array, contacts: string[], old: string[]) {
  const advanced = !!ngAdvanced.read(b);
  const oldAdvanced = !!ngAdvanced.read(original);
  const modeChanged = advanced !== oldAdvanced;
  const changed = (pos: number, bytes: number) => differs(b, original, pos, bytes);
  const downstream = (i: number) => {
    const before = oldAdvanced ? ngFunction(original, 'layer', i) : 'button';
    const after = advanced ? ngFunction(b, 'layer', i) : 'button';
    if (before !== after) return true;
    return after === 'button' ? changed(ngOutput(i), 2) : changed(ngLayer(i), 3);
  };
  return Array.from({ length: 128 }, (_, i) => {
    const at = ngContact(i);
    const kind = ngFunction(b, 'contact', i);
    const virtualKind = ngFunction(b, 'layer', i);
    const logical = automatic(b, i);
    const virtual = (advanced || virtualKind === 'storage' ? '' : 'Bypassed · ') + ngLabel(virtualKind);
    const oldKind = ngFunction(original, 'contact', i);
    const pair = kind === 'encoder' || oldKind === 'encoder';
    let edited = changed(at, pair && !(i & 1) ? 6 : 3) || changed(ngLayer(i), 3) || changed(ngOutput(i), 2) ||
      kind !== oldKind || contacts[i] !== old[i] || modeChanged && virtualKind !== 'button';
    const destination = (to: number) => {
      if (to >= 128) return 'Stored destination ' + (to + 1);
      const via = to === i ? '' : ' · Line ' + (to + 1);
      if (downstream(to)) edited = true;
      return ngRoutedOutput(b, to) + via;
    };
    const shift = (bit: 0 | 1) => {
      if (kind !== 'button' || b[at] & (1 << bit)) return '';
      const to = b[at + bit + 1];
      return destination(to);
    };
    const normal = kind === 'button' ? destination(i) : kind === 'continuation' ? 'Pair with ' + i : ngLabel(kind);
    const shift1 = shift(0), shift2 = shift(1);
    const layerDetails = describeSettings(b, ngRecordSettings(b, 'layer', i));
    const details = [describeSettings(b, ngRecordSettings(b, 'contact', i)), layerDetails && 'Virtual · ' + layerDetails];
    if (kind === 'buttonX' || kind === 'subButton') {
      const map = ngButtonRoutes(b, i);
      for (const route of map?.routes ?? []) {
        if (route.line !== null) details.push(route.label + ' → ' + destination(route.line - 1));
      }
      if (map) details.push(...map.issues);
    }
    const active = !!(edited || contacts[i] || i < b[0x1d] || outputAt(b, ngOutput(i)) !== 'auto' ||
      kind !== 'button' && kind !== 'none' && kind !== 'noFunction' || advanced && virtualKind !== 'button' && virtualKind !== 'none' || shift1 || shift2);
    return { number: i + 1, control: contacts[i], source: '', active, changed: edited, physical: kind === 'radio' ? 'Radio ' + radioSummary(b[at + 1]) : ngLabel(kind),
      virtual, logical, normal, shift1, shift2, details: details.filter(Boolean).join(' · ') };
  });
}

function axisRows(b: Uint8Array, original: Uint8Array, axes: string[], old: string[]) {
  return Array.from({ length: 32 }, (_, i) => {
    const at = ngAxis(i), axis = b[at] & 31, v = ngVirtual(axis);
    const enabled = !!(b[at] & 32), curved = !!(b[v + 1] & 8), index = b[v + 1] & 7;
    const linked = !!(b[v + 5] & 64), combine = b[v + 7] & 15;
    const changed = differs(b, original, at, 4) || differs(b, original, v, 12) || axes[axis] !== old[axis] ||
      curved && differs(b, original, ngCurve(index), 10);
    const mode = [!enabled && 'Disabled', b[at + 1] & 1 && 'Centred', b[at] & 128 && 'Inverted output',
      b[at + 1] & 128 && 'Reversed source', b[v] & 4 && 'Inverted input', b[v + 5] & 1 && 'Relative',
      combine && 'Combine ' + combine].filter(Boolean).join(' · ');
    return { number: i + 1, active: enabled || changed, changed, usage: ngUsageLabel(ngUsageIndex(b, i)), mode,
      sensor: 'Virtual ' + (axis + 1) + (axes[axis] ? ' · ' + axes[axis] : ''), precision: (b[at + 2] & 15) + ' bit',
      deadzone: (linked ? 'Paired with ' + (b[v + 3] + 1) : b[v + 3] / 10 + '%') + ' / ' + b[v + 4] / 10 + '%',
      anti: b[at + 3] / 10 + '%', curve: curved ? 'Curve ' + (index + 1) : 'Off' };
  });
}

/** The three records on a row share a line number. Only trace direct
 * momentary routes. Timed, multi-output and stateful functions are named. */
export function ngDeviceReport(name: string, b: Uint8Array, original: Uint8Array): DeviceReport {
  if (b.length !== NG_PAIR || original.length !== NG_PAIR) throw new Error('Choose two complete V20 records.');
  const current = units(b), old = original === b ? current : units(original);
  return { name, format: 'V20', firmware: firmwareText(b),
    buttons: buttonRows(b, original, current.contacts, old.contacts),
    axes: axisRows(b, original, current.axes, old.axes), logic: reportLogic(b, original) };
}
