import { packager } from '@electron/packager';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { verifyMacDeployment } from './mac-deployment.mjs';
import { buildHelpers } from './native.mjs';
import { runtimeDownload, withNetworkRetry } from './electron-download.mjs';

const manifest = JSON.parse(await readFile('package.json', 'utf8'));
const dir = path.resolve('build/stage');
const platform = process.env.TARGET_PLATFORM || process.platform;
const arch = process.env.TARGET_ARCH || process.arch;
if (!['darwin', 'win32', 'linux'].includes(platform) || !['x64', 'arm64'].includes(arch)) throw new Error('Unsupported target');
await rm(dir, { recursive: true, force: true });
await mkdir(dir, { recursive: true });
const tray = platform === 'darwin' ? ['build/trayTemplate.png', 'build/trayTemplate@2x.png'] :
  platform === 'win32' ? ['build/icon.ico'] : [];
for (const asset of ['dist', 'electron', 'build/icon.png', ...tray]) {
  await cp(asset, path.join(dir, asset), { recursive: true });
}
const { name, productName, version, main, license, author, description } = manifest;
const helpers = await buildHelpers(platform, arch);
await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name, productName, version, main, license, author, description }));
const electronVersion = manifest.devDependencies.electron;
const download = runtimeDownload(electronVersion, platform, arch, process.env.electron_config_cache);
const [out] = await withNetworkRetry(() => packager({
  dir, platform, arch, out: 'release', overwrite: true, asar: true, prune: false, extraResource: helpers,
  appBundleId: 'io.github.weldawadyathink.vkbunleashed',
  electronVersion, download, name: productName,
  icon: path.resolve('build/icon'), executableName: 'VKB Unleashed', appVersion: version,
  win32metadata: { ProductName: productName, FileDescription: 'VKB controller configuration and diagnostics' },
}));
if (platform === 'darwin' && process.platform === 'darwin') {
  const bundle = path.join(out, productName + '.app');
  verifyMacDeployment(bundle, productName);
  execFileSync('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' });
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', bundle], { stdio: 'inherit' });
}
console.log('Built', out);
