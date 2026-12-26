import { buildOfflineApp } from './offline.mjs';
import { Resvg } from '@resvg/resvg-js';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const logo = await readFile('public/mark.svg');
const png = width => new Resvg(logo, { fitTo: { mode: 'width', value: width } }).render().asPng();
await mkdir('build', { recursive: true });
await writeFile('build/icon.png', png(512));

// The notification area on macOS tints a monochrome template automatically.
const tray = logo.toString().replace(/<rect[^>]*\/>/, '').replace(/fill="#[0-9a-f]+"/gi, 'fill="#000"');
for (const scale of [1, 2]) {
  const image = new Resvg(tray, { fitTo: { mode: 'width', value: 18 * scale } }).render();
  await writeFile('build/trayTemplate' + (scale === 2 ? '@2x' : '') + '.png', image.asPng());
}

// ICNS and ICO both accept embedded PNGs. Generate the bundle icons on every host from one path.
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.write(type);
  head.writeUInt32BE(8 + data.length, 4);
  return Buffer.concat([head, data]);
}
const sizes = [16, 32, 64, 128, 256, 512, 1024];
const icns = ['icp4', 'icp5', 'icp6', 'ic07', 'ic08', 'ic09', 'ic10'];
await writeFile('build/icon.icns', chunk('icns', Buffer.concat(sizes.map((n, i) => chunk(icns[i], png(n))))));
const images = sizes.slice(0, 5).map(png);
const ico = Buffer.alloc(6 + images.length * 16);
ico.writeUInt16LE(1, 2);
ico.writeUInt16LE(images.length, 4);
let offset = ico.length;
images.forEach((image, i) => {
  const at = 6 + i * 16;
  ico[at] = ico[at + 1] = sizes[i] % 256;
  ico.writeUInt16LE(1, at + 4);
  ico.writeUInt16LE(32, at + 6);
  ico.writeUInt32LE(image.length, at + 8);
  ico.writeUInt32LE(offset, at + 12);
  offset += image.length;
});
await writeFile('build/icon.ico', Buffer.concat([ico, ...images]));

const licenses = [await readFile('../LICENSE', 'utf8')];
const { dependencies } = JSON.parse(await readFile('package.json', 'utf8'));
const runtime = new Set([...Object.keys(dependencies), 'scheduler', 'loose-envify', 'js-tokens']);
for (const name of [...runtime].sort()) {
  const file = 'node_modules/' + name + '/LICENSE';
  const text = await readFile(file, 'utf8').catch(() => readFile(file + '.md', 'utf8'));
  licenses.push(name + '\n\n' + text);
}
await writeFile('dist/licenses.txt', licenses.join('\n\n' + '-'.repeat(76) + '\n\n'));
await buildOfflineApp(png);
