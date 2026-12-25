import { execFileSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const { version, productName } = JSON.parse(await readFile('package.json', 'utf8'));
const { platform } = process;
const arch = process.env.TARGET_ARCH || process.arch;
if (!['arm64', 'x64'].includes(arch)) throw new Error('Unsupported architecture');
const host = { win32: 'windows', darwin: 'macos', linux: 'linux' }[platform];
const directory = productName + '-' + platform + '-' + arch;
await mkdir('artifacts', { recursive: true });
const output = resolve('artifacts', `VKB-Unleashed-${version}-${host}-${arch}`);
const run = (exe, args) => execFileSync(exe, args, { cwd: 'release', stdio: 'inherit' });
if (platform === 'darwin') {
  run('/usr/bin/ditto', ['-c', '-k', '--keepParent', directory + '/' + productName + '.app', output + '.zip']);
} else if (platform === 'win32') {
  run('tar.exe', ['-a', '-cf', output + '.zip', directory]);
} else {
  run('tar', ['-czf', output + '.tar.gz', directory]);
}
