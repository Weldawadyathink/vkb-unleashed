import type { Page } from '../Workspace';

// Deep links are checked against the bundled documentation in guide.test.ts.
export const workspaceHelp: Record<Page, string> = {
  stick: 'CONTROL-MAPS',
  setup: 'AXES#quick-setup',
  axes: 'AXES',
  detents: 'DETENTS',
  buttons: 'BUTTONS',
  macros: 'MACROS',
  leds: 'LIGHTING',
  device: 'DEVICE',
  live: 'TESTER#check-a-setup',
  report: 'PROFILES#print-or-share-assignments',
  bindings: 'BINDINGS',
  link: 'LINK',
  zlink: 'ZLINK',
  calibrate: 'AXES#guided-calibration',
  diagnostics: 'CHECKS',
  firmware: 'FIRMWARE',
  block: 'FORMATS#what-is-checked',
  games: 'PROFILES#start-game-detection-on-several-controllers',
};

export const v20Help = [
  'V20#edit-an-offline-copy', 'V20#edit-a-shared-curve', 'V20#route-axes-to-buttons',
  'V20#edit-button-functions', 'V20#review-unit-bindings', 'V20#configure-the-controller-and-hats',
  'V20#create-a-lighting-rule', 'V20#build-a-boolean-rule', 'V20#restore-selected-sections',
  'V20#edit-a-v20-macro-bank', 'V20#print-or-export-assignments', 'BINDINGS',
];
