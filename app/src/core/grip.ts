import { zoneInfo } from './axes';
import { firmwareWord } from './block';
import { getBits, setBits } from './schema';
import { choice, computed, flag, setting, type Setting } from './settings';

const trigger = 0x31c, brake = 0x328;
const triggerEnable = flag('Enable folding trigger', trigger + 5, 7);
const brakeEnable = flag('Enable brake lever', brake, 0);
const triggerFirst = setting('First trigger line', trigger + 1, 1, 7, { offset: 1 });
const brakeFirst = setting('First brake line', brake, 1, 7, { offset: 1 });
const safe = flag('Safe', trigger + 6, 0);
const armed = flag('Armed', trigger + 6, 6);
const fire1 = flag('Fire 1', trigger + 6, 1);
const fire2 = flag('Fire 2', trigger + 6, 2);
const low = flag('Low limit', brake + 1, 1);
const high = flag('High limit', brake + 1, 2);

const triggerFields = [
  triggerFirst, safe, armed, fire1, fire2,
  flag('Pulse on Safe and Armed', trigger + 6, 7, { hint: 'Uses the toggle pulse duration' }),
  choice('Fire mode', trigger + 7, 0, 2, ['M0', 'M1', 'M2']),
];
const triggerThresholds = [
  setting('Armed threshold', trigger, 5, 4, { min: 1 }),
  setting('Fire threshold', trigger + 6, 3, 3, { min: 1 }),
];
const brakeFields = [brakeFirst, low, high, flag('Brake pulse', brake + 1, 0)];
const brakeThresholds = [setting('Brake threshold', brake + 1, 3, 3, { min: 1 })];

function triggerAxis(fw: number): Setting[] {
  if (fw >= 0x219f) return [];
  if (fw >= 0x2140) return [setting('Trigger axis', trigger, 0, 5, { offset: 1, max: 16 })];
  return [
    setting('Virtual controller', trigger, 3, 2, { offset: 1 }),
    setting('Trigger axis', trigger, 0, 3, { offset: 1 }),
    setting('KdHi', trigger + 2, 0, 8), setting('KdLo', trigger + 3, 0, 8),
    setting('Bias', trigger + 4, 0, 13, { signed: true }), setting('Base', trigger + 5, 5, 2),
  ];
}

function brakeAxis(fw: number): Setting[] {
  if (fw >= 0x219f) return [];
  return [computed('Brake axis',
    b => 8 * getBits(b, brake + 1, 6, 2) + getBits(b, brake + 2, 0, 5) + 1,
    (b, n) => {
      setBits(b, brake + 1, 6, 2, (n - 1) >> 3);
      setBits(b, brake + 2, 0, 5, (n - 1) & 7);
    }, { min: 1, max: 16 })];
}

export type GripInput = 'trigger' | 'brake';

/** Keep disabled holes. Armed is always the fourth line, even though it precedes Fire on the panel. */
export function gripLines(b: Uint8Array, input: GripInput) {
  const isTrigger = input === 'trigger';
  const first = (isTrigger ? triggerFirst : brakeFirst).read(b);
  const enabled = (isTrigger ? triggerEnable : brakeEnable).read(b);
  const flags = isTrigger ? [safe, fire1, fire2, armed] : [brakeEnable, low, high];
  return flags.map((def, i) => ({
    line: first + i, label: def === brakeEnable ? 'Brake' : def.label, active: !!enabled && !!def.read(b),
  }));
}

export function gripControls(b: Uint8Array, input: GripInput) {
  const fw = firmwareWord(b);
  return input === 'trigger' ? {
    enable: triggerEnable, fields: triggerFields, thresholds: triggerThresholds,
    axis: triggerAxis(fw), start: trigger, size: 8, supported: fw >= 0x1900,
  } : {
    enable: brakeEnable, fields: brakeFields, thresholds: brakeThresholds,
    axis: brakeAxis(fw), start: brake, size: 3, supported: fw >= 0x1940,
  };
}

export function gripWarnings(b: Uint8Array) {
  const used = new Map<number, string>();
  const warnings: string[] = [];
  for (let i = 0; i < 8; i++) {
    const z = zoneInfo(b, i);
    for (let line = z.first; line <= z.end; line++) used.set(line, 'axis ' + (i + 1));
  }
  for (const input of ['trigger', 'brake'] as const) {
    const { enable, supported, thresholds } = gripControls(b, input);
    if (!supported || !enable.read(b)) continue;
    const lines = gripLines(b, input).filter(l => l.active);
    if (!lines.length) warnings.push('Enable at least one trigger position to send button events.');
    for (const { line, label } of lines) {
      if (line > 128) warnings.push(label + ' falls outside the 128 button lines.');
      else if (used.has(line)) warnings.push(label + ' shares line ' + line + ' with ' + used.get(line) + '.');
      used.set(line, label);
    }
    for (const def of thresholds) if (!def.read(b)) warnings.push(def.label + ' is below the supported range.');
  }
  return warnings;
}
