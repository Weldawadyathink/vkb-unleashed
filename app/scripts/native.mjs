import { execFileSync } from 'node:child_process';
import { mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const source = 'native/usb-info.cpp';

export async function buildHelper(platform, arch) {
  if (platform !== process.platform || !['arm64', 'x64'].includes(arch) ||
      (platform !== 'darwin' && arch !== process.arch))
    throw new Error('Build on the target OS and CPU, or build either macOS CPU on a Mac.');
  await mkdir('build', { recursive: true });
  const target = 'build/usb-info' + (platform === 'win32' ? '.exe' : '');
  const run = (exe, args) => execFileSync(exe, args, { stdio: 'inherit', windowsHide: true });
  if (platform === 'win32') {
    const vswhere = path.join(process.env['ProgramFiles(x86)'] || process.env.ProgramFiles,
      'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
    const vs = execFileSync(vswhere, ['-latest', '-products', '*', '-property', 'installationPath'], { encoding: 'utf8' }).trim();
    if (!vs) throw new Error('Install the Visual Studio C++ build tools for this architecture.');
    const env = path.join(vs, 'VC', 'Auxiliary', 'Build', 'vcvarsall.bat');
    await access(env);
    const compiler = arch === 'x64' ? 'x64' : 'arm64';
    const script = 'call "' + env + '" ' + compiler + ' && cl.exe /nologo /W4 /EHsc /std:c++17 /MT /O2 /DUNICODE /D_UNICODE ' +
      'native\\usb-info.cpp /Fobuild\\usb-info.obj /Febuild\\usb-info.exe setupapi.lib hid.lib';
    execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', script],
      { windowsVerbatimArguments: true, stdio: 'inherit' });
  } else {
    const flags = ['-std=c++17', '-Wall', '-Wextra', '-O2', source, '-o', target];
    if (platform === 'darwin') {
      run('/usr/bin/clang++', [...flags, '-arch', arch === 'arm64' ? 'arm64' : 'x86_64',
        '-framework', 'IOKit', '-framework', 'CoreFoundation']);
      run('/usr/bin/codesign', ['--force', '--sign', '-', target]);
    } else run('c++', flags);
  }
  if (arch === process.arch)
    assert.equal(execFileSync(target, ['--check'], { encoding: 'ascii' }).trim(), '12 58005400');
  return path.resolve(target);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await buildHelper(process.platform, process.arch);
