import { execFileSync } from 'node:child_process';
import { access, chmod, copyFile, cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

if (process.platform !== 'linux') throw new Error('Build the Debian package on Linux.');
const arch = process.env.TARGET_ARCH || process.arch;
if (!['arm64', 'x64'].includes(arch)) throw new Error('Unsupported Debian architecture.');
const debArch = arch === 'x64' ? 'amd64' : 'arm64';
const { version, productName, name } = JSON.parse(await readFile('package.json', 'utf8'));
if (name !== 'vkb-unleashed' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid package metadata.');
const source = resolve('release', productName + '-linux-' + arch);
const output = resolve('artifacts', 'VKB-Unleashed-' + version + '-linux-' + arch + '.deb');
const files = 'packaging/linux/';
await access(join(source, 'resources', 'app.asar'));
await mkdir('artifacts', { recursive: true });
const stage = await mkdtemp(resolve('build', 'debian-'));
try {
  const installed = join(stage, 'opt', name);
  for (const dir of ['DEBIAN', 'opt', 'usr/bin', 'usr/share/applications', 'usr/share/icons/hicolor/512x512/apps',
    'usr/share/vkb-unleashed', 'usr/share/doc/vkb-unleashed', 'usr/lib/udev/rules.d']) {
    await mkdir(join(stage, dir), { recursive: true });
  }
  await chmod(stage, 0o755);
  await cp(source, installed, { recursive: true });
  await rename(join(installed, productName), join(installed, name));
  // Use Chromium's namespace sandbox. Do not install setuid helpers.
  await rm(join(installed, 'chrome-sandbox'), { force: true });
  await chmod(join(installed, name), 0o755);
  await symlink('/opt/vkb-unleashed/vkb-unleashed', join(stage, 'usr/bin/vkb-unleashed'));
  await copyFile(files + 'vkb-unleashed.desktop', join(stage, 'usr/share/applications/vkb-unleashed.desktop'));
  await copyFile(files + 'vkb-unleashed.apparmor', join(stage, 'usr/share/vkb-unleashed/vkb-unleashed.apparmor'));
  await copyFile(files + '70-vkb-unleashed.rules', join(stage, 'usr/lib/udev/rules.d/70-vkb-unleashed.rules'));
  await copyFile('build/icon.png', join(stage, 'usr/share/icons/hicolor/512x512/apps/vkb-unleashed.png'));
  await copyFile('dist/licenses.txt', join(stage, 'usr/share/doc/vkb-unleashed/copyright'));
  for (const script of ['postinst', 'prerm']) {
    const target = join(stage, 'DEBIAN', script);
    await copyFile(files + script, target);
    await chmod(target, 0o755);
  }
  const size = parseInt(execFileSync('du', ['-sk', '--apparent-size', stage], { encoding: 'ascii' }), 10);
  const dependencies = ['libasound2t64 | libasound2', 'libatk-bridge2.0-0t64 | libatk-bridge2.0-0', 'libatk1.0-0t64 | libatk1.0-0',
    'libatspi2.0-0t64 | libatspi2.0-0', 'libc6', 'libcairo2', 'libcups2t64 | libcups2', 'libdbus-1-3', 'libdrm2', 'libexpat1',
    'libgbm1', 'libglib2.0-0t64 | libglib2.0-0', 'libgtk-3-0t64 | libgtk-3-0', 'libnspr4', 'libnss3', 'libpango-1.0-0',
    'libstdc++6', 'libudev1', 'libx11-6', 'libxcb1', 'libxcomposite1', 'libxdamage1', 'libxext6', 'libxfixes3',
    'libxkbcommon0', 'libxrandr2', 'procps'];
  await writeFile(join(stage, 'DEBIAN/control'), [
    'Package: ' + name, 'Version: ' + version, 'Architecture: ' + debArch, 'Priority: optional', 'Section: utils',
    'Maintainer: VKB Unleashed contributors <Weldawadyathink@users.noreply.github.com>',
    'Homepage: https://github.com/Weldawadyathink/vkb-unleashed',
    'Installed-Size: ' + size, 'Depends: ' + dependencies.join(', '),
    'Description: VKB flight controller configuration and diagnostics',
    ' Independent desktop tool for joystick, throttle and pedal setup.', '',
  ].join('\n'));
  // Electron Packager creates its output in a private temporary directory.
  // Normalize installed data for regular users as well as a restrictive umask.
  execFileSync('chmod', ['-R', 'u=rwX,go=rX', stage]);
  execFileSync('dpkg-deb', ['--build', '--root-owner-group', '-Zxz', '-z3', stage, output], { stdio: 'inherit' });
} finally {
  await rm(stage, { recursive: true, force: true });
}
