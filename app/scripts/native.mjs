import { execFileSync } from 'node:child_process';
import { mkdir, access, copyFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { macMinimum } from './mac-deployment.mjs';

const source = 'native/usb-info.cpp';

export async function buildHelpers(platform, arch) {
  if (platform !== process.platform || !['arm64', 'x64'].includes(arch) ||
      (platform !== 'darwin' && arch !== process.arch))
    throw new Error('Build on the target OS and CPU, or build either macOS CPU on a Mac.');
  await mkdir('build', { recursive: true });
  const target = 'build/usb-info' + (platform === 'win32' ? '.exe' : '');
  const helpers = [path.resolve(target)];
  const run = (exe, args) => execFileSync(exe, args, { stdio: 'inherit', windowsHide: true });
  if (platform === 'win32') {
    const vswhere = path.join(process.env['ProgramFiles(x86)'] || process.env.ProgramFiles,
      'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
    const vs = execFileSync(vswhere, ['-latest', '-products', '*', '-property', 'installationPath'], { encoding: 'utf8' }).trim();
    if (!vs) throw new Error('Install the Visual Studio C++ build tools for this architecture.');
    const env = path.join(vs, 'VC', 'Auxiliary', 'Build', 'vcvarsall.bat');
    await access(env);
    const compiler = arch === 'x64' ? 'x64' : 'arm64';
    const compile = ' && cl.exe /nologo /W4 /EHsc /std:c++17 /MT /O2 /DUNICODE /D_UNICODE ';
    const script = 'call "' + env + '" ' + compiler +
      compile + 'native\\usb-info.cpp /Fobuild\\usb-info.obj /Febuild\\usb-info.exe setupapi.lib hid.lib' +
      compile + 'native\\game-names.cpp /Fobuild\\game-names.obj /Febuild\\game-names.exe wtsapi32.lib';
    execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', script],
      { windowsVerbatimArguments: true, stdio: 'inherit' });
    const games = path.resolve('build/game-names.exe');
    helpers.push(games);
    // A real Unicode basename must survive the OS query and binary pipe,
    // including on a machine with a different console output code page.
    const renamed = path.resolve('build/Unleashed 模拟飞行 Épreuve.exe');
    await copyFile(games, renamed);
    try {
      const names = execFileSync(renamed, [], { windowsHide: true, timeout: 5000, maxBuffer: 4 << 20 }).toString('utf16le');
      assert.ok(names.endsWith('\0\0') && names.split('\0').includes(path.basename(renamed)), 'Unicode game detection failed.');
    } finally { await rm(renamed, { force: true, maxRetries: 3, recursive: true }); }
  } else {
    const flags = ['-std=c++17', '-Wall', '-Wextra', '-O2', source, '-o', target];
    if (platform === 'darwin') {
      run('/usr/bin/clang++', [...flags, '-arch', arch === 'arm64' ? 'arm64' : 'x86_64',
        '-mmacos-version-min=' + macMinimum, '-Werror=unguarded-availability-new',
        '-framework', 'IOKit', '-framework', 'CoreFoundation']);
      run('/usr/bin/codesign', ['--force', '--sign', '-', target]);
    } else run('c++', flags);
  }
  if (arch === process.arch)
    assert.equal(execFileSync(target, ['--check'], { encoding: 'ascii' }).trim(), '12 58005400');
  return helpers;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await buildHelpers(process.platform, process.arch);
