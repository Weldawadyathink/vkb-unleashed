/** Stable IDs keep each synthetic controller's saved profiles and desktop rules separate. */
export const DEMOS = {
  gladiator: { id: 0, name: 'Gladiator EVO R', pid: 0x0200, summary: 'SCG grip, mini-stick and base encoder' },
  left: { id: 9, name: 'Gladiator EVO L', pid: 0x0201, summary: 'Upright left-hand Space Combat grip' },
  omni: { id: 1, name: 'Gladiator EVO Omni L', pid: 0x3201, summary: 'Left-hand SCG on an Omni Throttle adapter' },
  gunfighter: { id: 2, name: 'Gunfighter MCG Pro', pid: 0x0125, summary: 'BlackBox, folding trigger and brake lever' },
  f14: { id: 3, name: 'Gunfighter F-14', pid: 0x0128, summary: 'Weapon selector, two-stage trigger and hat' },
  stecs: { id: 4, name: 'STECS Standard', pid: 0x012e, summary: 'Twin throttles, modular grip, ATEM and STEM' },
  space: { id: 5, name: 'STECS Space', pid: 0x0136, summary: 'Space grip, pointer and speed limiter' },
  gnx: { id: 6, name: 'GNX USB Controller', pid: 0x2234, summary: 'THQ throttle quadrant, SEM and FSM-GA' },
  scgm: { id: 8, name: 'SCG-M grip', pid: 0x0200, summary: 'Replaceable A1 and C1, brake and 16-sensor calibration' },
  rudder: { id: 7, name: 'T-Rudder pedals', pid: 0x0100, summary: 'Yaw, linked toe brakes and a virtual axis' },
} as const;
export type DemoKey = keyof typeof DEMOS;
export const demoKeys = Object.keys(DEMOS) as DemoKey[];
export const demoKey = (s: string | null): DemoKey => s && Object.hasOwn(DEMOS, s) ? s as DemoKey : 'gladiator';
