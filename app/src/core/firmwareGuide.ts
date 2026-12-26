import { modelCandidates, type FirmwareModel } from './firmware';

interface Option {
  name: string;
  note: string;
  titles?: string[];
  family?: string;
}

export interface HardwareAnswers { family: number; variant: number; mount: number }

export interface Guide {
  name: string;
  question: string;
  options: Option[];
}

// Hardware distinctions from the 2.20.C ZIP's NXT, GNX and STECS guides
// and VKB's BlackBox reference. Always ask the pilot to select the image.
export const firmwareGuides: Guide[] = [
  {
    name: 'Gladiator NXT or EVO', question: 'Controls beside the base throttle', options: [
      { name: 'Two encoders', titles: ['Gladiator NXT', 'Gladiator NXT OTA'],
        note: 'Original NXT electronics. An upgraded gimbal or added GNX module does not change the base firmware.' },
      { name: 'Up/down switch on left, encoder on right', titles: ['Gladiator EVO', 'Gladiator EVO OTA'],
        note: 'EVO electronics. Check the grip connection, even if extra GNX panels are attached.' },
    ],
  },
  {
    name: 'STECS', question: 'Throttle grip', options: [
      { name: 'Modern Mk.I or Mk.II', titles: ['STECS Unified'], note: 'Use the Unified variant for either Modern grip.' },
      { name: 'Space · left hand', titles: ['STECS Unified'], note: 'The left Space grip shares the Unified image with Modern grips.' },
      { name: 'Space · right hand', titles: ['STECS COSMO R'], note: 'The right Space grip uses its own COSMO R image.' },
    ],
  },
  {
    name: 'BlackBox', question: 'Box and boot button', options: [
      { name: 'Orange metal case', family: 'BlackBox MK1', note: 'BlackBox Mk.I. Check the attached grip or pedals and the intended operating mode.' },
      { name: 'Black case with grey button', family: 'BlackBox MK2', note: 'BlackBox Mk.II. Check the attached grip or pedals and the intended operating mode.' },
      { name: 'Black case with red button', family: 'BlackBox MK3', note: 'BlackBox Mk.III. The box revision and the Gunfighter base revision can differ.' },
    ],
  },
  {
    name: 'Standalone GNX USB Controller', question: 'Controller startup', options: [
      { name: 'Normal startup', titles: ['GNX USB Controller'], note: 'For the separate GNX USB controller. Panels plugged into a Gladiator follow its base.' },
      { name: 'Trouble starting the controller', titles: ['GNX USB Controller Mod Start'], note: 'VKB provides the Mod Start variant for startup problems.' },
    ],
  },
  {
    name: 'Gladiator K or Mk.II', question: 'Base model', options: [
      { name: 'Gladiator-K', titles: ['Gladiator-K SCG', 'Gladiator-K SCG L', 'Gladiator-K F14', 'Gladiator-K KG12 Pro', 'Gladiator-K MCG', 'Gladiator-K MCG Pro'],
        note: 'Match the exact grip variant, including the left-hand SCG.' },
      { name: 'Gladiator Mk.II with KG12', titles: ['Gladiator-MK2 KG12'], note: 'Check the base model and KG12 grip.' },
    ],
  },
  {
    name: 'First-generation controllers', question: 'Original controller or board', options: [
      { name: 'Black Mamba', titles: ['BlackMamba', 'BlackMamba MCG Pro'], note: 'Check whether an MCG Pro grip is fitted.' },
      { name: 'Fat Mamba', titles: ['MambaFat', 'MambaFat MCG Pro'], note: 'Check whether an MCG Pro grip is fitted.' },
      { name: 'Vintage Mamba', titles: ['MambaVintage', 'MambaVintage MCG Pro'], note: 'Check whether an MCG Pro grip is fitted.' },
      { name: 'King Cobra', titles: ['KingCobra'], note: 'Check the model label for the standard King Cobra.' },
      { name: 'Fat King Cobra', titles: ['KingCobra Fat'], note: 'Use only for the Fat variant of King Cobra.' },
      { name: 'MKXXI', titles: ['MKXXI'], note: 'Confirm the board is marked MKXXI.' },
      { name: 'NJoy32 board', titles: ['NJoy32'], note: 'Many products report NJoy32. The platform name alone cannot identify this board.' },
      { name: 'ThrottleBox', titles: ['ThrottleBox'], note: 'Verify the original ThrottleBox controller.' },
      { name: 'TinyBox', titles: ['TinyBox'], note: 'Verify the TinyBox controller and attached hardware.' },
    ],
  },
];

export const mounts = ['Straight grip connection', 'Omni Throttle adapter'];

export function guidedModels(models: readonly FirmwareModel[], family: number, variant: number, mount: number) {
  const option = firmwareGuides[family]?.options[variant];
  if (!option || (family === 0 && (mount !== 0 && mount !== 1))) return [];
  return models.filter(m => option.family ? m.family === option.family :
    family === 0 ? m.title === option.titles?.[mount] : option.titles?.includes(m.title));
}

/** A device name may identify a stick or grip without identifying the installed electronics. */
export function firmwareMatch(name: string, product?: number, version?: number, platform = '') {
  const candidates = modelCandidates(name, product, version, platform);
  // NJoy32 and NXT are generic platform strings also used by related devices.
  // An explicit second family or box revision, on the other hand, must agree.
  const explicit = /black[ _-]?box|\bbb(?:[ _.-]|[123]|$)|stecs|gladiator|mamba|king[ _-]?cobra|tiny[ _-]?box|throttle[ _-]?box/i;
  if (explicit.test(platform)) {
    const named = modelCandidates(name, undefined, version);
    const reported = modelCandidates(platform, undefined, version);
    if (named.length && reported.length && !named.some(m => reported.includes(m) ||
        (m.title.startsWith('Gladiator EVO') && reported.some(p => p.title.startsWith('Gladiator EVO')))))
      return { candidates: [], conflict: true, needsGuide: false };
  }
  const first = candidates[0];
  // Different BlackBox revisions share several product names. Also distinguish
  // ambiguous Gladiator bases and Mamba models within the same catalog family.
  const needsGuide = !first || candidates.some(m => m.family !== first.family) ||
    (first.family === 'First generation' && candidates.some(m => m.title.split(' ')[0] !== first.title.split(' ')[0]));
  return { candidates, conflict: false, needsGuide };
}

export function hardwareNote(model: FirmwareModel) {
  const { family, title } = model;
  if (family === 'First generation') return (title.includes('Mamba') ?
    (title.endsWith('MCG Pro') ? 'For the MCG Pro grip. ' : 'Check for a separate MCG Pro image before choosing this file. ') : '') +
    'Confirm the exact board and bootloader. Older bootloaders may require the original VKB tools.';
  if (family === 'Gladiator K & MK2') return title.startsWith('Gladiator-MK2') ? 'Verify the Mk.II base and KG12 grip.' :
    'Verify the Gladiator-K base and grip. Left and right SCG grips use different files.';
  if (family === 'STECS') return (title === 'STECS COSMO R' ? 'For the right-hand Space grip.' :
    'For Modern grips and the left-hand Space grip.') + ' Review the default configuration and connected modules after updating.';
  if (title.startsWith('Gladiator EVO') || title.startsWith('Gladiator NXT')) {
    const base = title.startsWith('Gladiator EVO') ? 'EVO base with a left switch and a right encoder.' : 'NXT base with two encoders.';
    return base + (title.endsWith(' OTA') ? ' Requires an Omni Throttle adapter.' : ' For a straight grip connection.');
  }
  if (title.startsWith('GNX USB')) return title.endsWith('Mod Start') ? 'For a standalone GNX USB controller with startup problems.' :
    'For a standalone GNX USB controller. Panels connected to a stick follow the stick firmware.';
  if (family.startsWith('BlackBox')) return ({
    'BlackBox MK1': 'Verify the orange metal BlackBox.',
    'BlackBox MK2': 'Verify the black BlackBox with a grey button.',
    'BlackBox MK3': 'Verify the black BlackBox with a red button.',
  } as Record<string, string>)[family];
  return '';
}
