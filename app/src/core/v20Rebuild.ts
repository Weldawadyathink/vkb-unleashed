import { outputSettings, partner, sensorSettings } from './axes';
import { blockCrcOk, firmwareWord, isProfileSize, looksLikeBlock, NG_RECORD, typeId } from './block';
import { axisInfo } from './input';
import { rebuildBuilder } from './rebuild';
import { CURVE_COUNT, CURVE_POINTS, curveBase, logicalAxisBase, physicalAxisBase } from './schema';
import { describeNgCurve, ngCurveUses } from './v20Curves';
import type { Setting } from './settings';
import { checkPair, ngAxis, ngAxisFields, ngCurve, ngOutput, ngVirtual, ngVirtualFields } from './v20';
import { ngWritePlan } from './v20Areas';

function named(fields: Setting[], label: string) {
  const target = fields.find(f => f.label === label);
  if (!target) throw new Error('This profile does not have the expected setting · ' + label);
  return target;
}

/** Translate the common fields of one older standard file onto an existing,
 * offline NG pair. The first record must stay byte-for-byte identical. */
export function planNgRebuild(current: Uint8Array, source: Uint8Array) {
  const base = checkPair(current).slice();
  if (!isProfileSize(source.length) || !looksLikeBlock(source) || !blockCrcOk(source))
    throw new Error('Choose a Classic, XT or XT2 profile with a valid checksum.');
  if (!typeId(base) || typeId(base) === 255 || typeId(base) !== typeId(source))
    throw new Error('The older profile is for a different controller type.');
  if ([base, source].some(b => firmwareWord(b) < 0x1000 || firmwareWord(b) >= 0x3000))
    throw new Error('Both profiles need a recognized firmware revision.');
  const { offer, setting, output, skipped, plan } = rebuildBuilder(base, source);
  // Both vendor converters traverse only the first eight source axis slots.
  // In NG, deadzones and filters share virtual processing. If bound to more
  // than one logical axis we would change every output that uses this input.
  const uses = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    const flags = base[ngAxis(i)];
    if (flags & 32) uses[flags & 31]++;
  }
  for (let i = 0; i < 8; i++) {
    const old = axisInfo(source, i), addr = ngAxis(i), from = logicalAxisBase(i);
    const label = 'Axis ' + (i + 1) + ' · ' + old.name + ' · ';
    const enabled = !!(base[addr] & 32);
    if (!old.enabled && !enabled) continue;
    if (!old.enabled || !enabled || (base[addr] & 31) !== old.sensor || old.sensor >= 8 ||
        (base[addr + 1] >> 1 & 63) !== (source[from + 1] & 15) || !!(base[addr + 1] & 1) !== old.centred) {
      skipped.push(label + 'Enable, binding, centre or usage differs.');
      continue;
    }
    const original = outputSettings(source, i), fields = ngAxisFields(i);
    setting('axes', label, named(fields, 'Invert output'), named(original.main, 'Inverted'));
    setting('axes', label, named(fields, 'Reverse source data'), named(original.main, 'Reverse source data'));
    const input = ngVirtual(i);
    if (old.sensor !== i || uses[i] !== 1 || ((base[input + 1] ^ source[physicalAxisBase(i) + 1]) & 16) ||
      !!(base[input + 5] & 1) !== !!(source[from + 6] & 128)) {
      skipped.push(label + 'Use a direct unshared binding with matching input and motion for deadzones, FA3 and filters.');
      continue;
    }
    const processing = ngVirtualFields(base, i);
    const fixedPosition = 'FA3 fixed value (%)';
    setting('fixed', label, named(processing, fixedPosition), named(original.motion, fixedPosition));
    if (partner(source, i) !== null || base[input + 5] & 64)
      skipped.push(label + 'Check circular deadzones manually.');
    else setting('axes', label, named(processing, 'Low deadzone (%)'), named(original.deadzones, 'Deadzone, centre / low (%)'));
    setting('axes', label, named(processing, 'High deadzone (%)'), named(original.deadzones, 'Deadzone, high (%)'));
    const filters = sensorSettings(i).filter;
    for (const f of filters) {
      const target = f.label === 'Dynamic filter threshold' ? 'Filter threshold' : f.label;
      setting('filters', label, named(processing, target), f);
    }
  }

  const curves = ngCurveUses(base);
  for (let i = 0; i < CURVE_COUNT; i++) {
    const from = ngCurve(i), at = curveBase(i);
    const gains = Array.from(source.subarray(at, at + CURVE_POINTS));
    const original = Array.from(base.subarray(from, from + CURVE_POINTS));
    if (original.every((v, j) => gains[j] === v)) continue;
    const label = 'Curve ' + (i + 1) + ' · ' + describeNgCurve(curves[i]);
    offer('curves', label, original.join(' '), gains.join(' '), b => b.set(gains, from));
  }
  for (let i = 0; i < 128; i++) output(i, ngOutput(i));
  return plan(draft => {
    if (draft.subarray(0, NG_RECORD).some((v, i) => v !== base[i]))
      throw new Error('Rebuilding would change the shared controller record.');
    if (draft.some((v, i) => v !== base[i])) ngWritePlan(base, draft);
    return draft;
  });
}
