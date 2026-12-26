import { firmwareWord, hasButtonExtension } from './block';
import { extensionEntry, getBits, physicalEntry, setBits } from './schema';
import { boundedIndex, choice, computed, flag, packed, setting, type Setting } from './settings';

const powers = Array.from({ length: 14 }, (_, i) => '×' + (1 << i));
export const multiplierBase = 0x5f0;
export const encoderMultipliers = Array.from({ length: 8 }, (_, i) =>
  setting('Multiplier ' + (i + 1), multiplierBase + 2 * i, 0, 12, { min: 1 }));

// Off is represented by a copy of the unmodified destination. The two-bit
// selectors in XT2 start at SHIFT, then select modal switch 1 or 2.
export function encoderModifier(b: Uint8Array, i: number, n: number) {
  const at = physicalEntry(boundedIndex(i, 127));
  const bits = 2 * boundedIndex(n - 1, 2);
  if (b[at + 1] === b[at + 1 + n]) return 0;
  return hasButtonExtension(b) ? 1 + getBits(b, extensionEntry(i), bits, 2) : 1;
}

function modifier(i: number, n: number, extended: boolean) {
  const at = physicalEntry(i), dest = at + n + 1, bits = (n - 1) * 2;
  const choices = ['Off', 'SHIFT' + n];
  if (extended) choices.push('Modal switch 1', 'Modal switch 2');
  return computed('Modifier ' + n, b => encoderModifier(b, i, n), (b, mode) => {
    if (encoderModifier(b, i, n) === mode) return;
    if (extended) setBits(b, extensionEntry(i), bits, 2, Math.max(0, mode - 1));
    const normal = b[at + 1];
    if (!mode) b[dest] = normal;
    // Pick a distinct button pair when enabling a dormant route. Never
    // increment a packed value into a trimmer or a nonexistent line 129.
    else if (b[dest] === normal) {
      b[dest] = normal < 125 ? normal + 2 : normal === 126 ? 124 : 0;
      // This new destination is a button pair. Do not resurrect a stored
      // Scroll flag from the former route, which the modifier UI cannot set.
      if (extended && firmwareWord(b) >= 0x217a) setBits(b, extensionEntry(i), n + 4, 1, 0);
    }
  }, { choices, hint: 'Matching the normal destination turns this modifier off.' });
}

// A normal edit must not silently activate a previously disabled route.
function followNormal(at: number, field: Setting): Setting {
  return { ...field, write(b, value) {
    const original = b[at + 1];
    field.write(b, value);
    for (const dest of [at + 2, at + 3]) if (b[dest] === original) b[dest] = b[at + 1];
  } };
}

export function encoderRoute(b: Uint8Array, i: number, n: number) {
  const at = physicalEntry(boundedIndex(i, 127)), byte = at + 1 + boundedIndex(n, 3);
  const value = (b[byte] + 1) & 255;
  const ext = hasButtonExtension(b) ? b[extensionEntry(i)] : 0;
  const active = !n || !!encoderModifier(b, i, n);
  const scroll = !!(ext & (16 << n)) && firmwareWord(b) >= 0x217a;
  const trimmer = !scroll && !!(value & 128);
  const action = scroll ? 2 : trimmer ? 1 : 0;
  const axis = trimmer ? 1 + (value & (ext & 128 ? 15 : 7)) : undefined;
  const slot = (ext & 128) && action ? (value >> 4) & 7 : undefined;
  const factor = !action ? undefined : slot === undefined ? 1 << ((value >> 3) & 15) : encoderMultipliers[slot].read(b);
  return { active, action, value, axis, slot, factor };
}

export function encoderFields(b: Uint8Array, i: number): Setting[] {
  const at = physicalEntry(boundedIndex(i, 127)), ext = extensionEntry(i);
  const extended = hasButtonExtension(b), fw = firmwareWord(b);
  const fields = [choice('Encoder type', at, 0, 3, ['Virtual', 'Advanced', '1/4', '2/4', '4/4'])];
  if (extended && fw >= 0x217e)
    fields.push(setting('Pulse length (ms)', ext + 1, 0, 4, { scale: 10, hint: '0 uses the global encoder pulse' }));
  if (extended && fw >= 0x217f) fields.push(choice('Pulse mode', ext + 1, 4, 2, ['Standard', 'GT1', 'GT+']));
  if (extended) fields.push(flag('Use multiplier table', ext, 7, {
    hint: 'Changes how axis and multiplier bits are decoded. Check all three routes after switching.',
  }));
  for (let n = 0; n < 3; n++) {
    const byte = at + n + 1, name = n === 0 ? 'Normal' : 'Modifier ' + n;
    if (n) fields.push(modifier(i, n, extended));
    const route = encoderRoute(b, i, n);
    if (!route.active) continue;
    // Typing 123 passes through 1 and 12. If a modifier equals either,
    // applying that prefix immediately would relink it to the normal route.
    const push = (f: Setting) => fields.push({
      ...(n ? f : followNormal(at, f)), commitOnBlur: !f.choices && (f.max ?? 0) >= 10,
    });
    const choices = ['Button pair', 'Trimmer'];
    if (!n && extended && fw >= 0x217a) choices.push('Scroll');
    push(computed(name + ' action', d => encoderRoute(d, i, n).action, (d, v) => {
      if (encoderRoute(d, i, n).action === v) return;
      if (extended && fw >= 0x217a) setBits(d, ext, n + 4, 1, +(v === 2));
      d[byte] = v ? 127 : i;
      if (n && d[byte] === d[at + 1]) d[byte] = v ? 128 : i === 126 ? 124 : i + 2;
    }, { choices }));
    if (!route.action) {
      push(packed(name + ' first output', byte, 0, 7, { min: 1, max: 127, hint: 'Second direction uses the next line' }));
      continue;
    }
    if (route.action === 1) push(packed(name + ' axis', byte, 0, route.slot === undefined ? 3 : 4, { offset: 1 }));
    else if (!n) push(packed('Scroll direction', byte, 0, 1, { choices: ['+', '−'] }));
    if (route.slot === undefined) push(packed(name + ' multiplier', byte, 3, 4, { choices: powers }));
    else push(packed(name + ' multiplier slot', byte, 4, 3, { offset: 1 }));
  }
  return fields;
}
