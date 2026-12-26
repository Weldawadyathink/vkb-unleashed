import { execFileSync } from 'node:child_process';
import path from 'node:path';

// Electron's Info.plist and executable set the minimum OS users can run.
// Keep the USB helper independent of the build machine's default SDK target.
export const macMinimum = '13.0';

function version(text) {
  if (!/^\d{1,3}(?:\.\d{1,3}){0,2}$/.test(text)) throw new Error('Invalid macOS minimum version.');
  const [major, minor = 0, patch = 0] = text.split('.').map(Number);
  return [major, minor, patch].join('.');
}

export function checkMacTargets(plist, files) {
  const expected = version(plist);
  if (expected !== version(macMinimum))
    throw new Error('Electron requires macOS ' + plist + '. Check the USB helper deployment target.');
  for (const [name, report] of Object.entries(files)) {
    // LC_BUILD_VERSION has a separate SDK version. Only minos is relevant.
    const targets = [...report.matchAll(/^\s*minos\s+([\d.]+)\s*$/gm)];
    if (targets.length !== 1 || version(targets[0][1]) !== expected)
      throw new Error(name + ' must target macOS ' + plist + '. Found ' + (targets[0]?.[1] || 'no build version') + '.');
  }
}

export function verifyMacDeployment(bundle, name) {
  const contents = path.join(bundle, 'Contents');
  const plist = execFileSync('/usr/bin/plutil', ['-extract', 'LSMinimumSystemVersion', 'raw', '-o', '-',
    path.join(contents, 'Info.plist')], { encoding: 'utf8' }).trim();
  const read = file => execFileSync('/usr/bin/xcrun', ['vtool', '-show-build', path.join(contents, file)], { encoding: 'utf8' });
  checkMacTargets(plist, {
    'Main executable': read('MacOS/' + name),
    'Electron framework': read('Frameworks/Electron Framework.framework/Versions/A/Electron Framework'),
    'USB helper': read('Resources/usb-info'),
  });
  console.log('Verified app, Electron and USB helper deployment targets for macOS ' + plist);
}
