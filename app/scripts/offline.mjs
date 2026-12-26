import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const digest = data => createHash('sha256').update(data).digest('base64');

/** Run after bundling and before copying the optional guide. The desktop shell
 * has its own installation and does not register a worker. */
export async function buildOfflineApp(png, root = 'dist') {
  const { version, productName, description } = JSON.parse(await readFile('package.json', 'utf8'));
  const file = name => path.join(root, name);
  const icons = [];
  for (const width of [192, 512]) {
    const src = 'icon-' + width + '.png';
    await writeFile(file(src), png(width));
    icons.push({ src, sizes: width + 'x' + width, type: 'image/png' });
  }
  const manifest = { name: productName, short_name: productName, description, id: './', start_url: './',
    scope: './', display: 'standalone', background_color: '#0b1017', theme_color: '#0b151e', icons };
  await writeFile(file('app.webmanifest'), JSON.stringify(manifest));
  const index = await readFile(file('index.html'), 'utf8');
  await writeFile(file('index.html'), index.replace('</head>',
    '<link rel="manifest" href="./app.webmanifest">\n<meta name="theme-color" content="#0b151e">\n</head>'));
  const bundle = (await readdir(file('assets'))).filter(name => /\.(js|css|png|woff2|svg)$/.test(name)).sort();
  const files = ['index.html', 'app.webmanifest', 'mark.svg', ...icons.map(i => i.src), 'licenses.txt',
    ...bundle.map(name => 'assets/' + name)];
  const assets = [];
  let bytes = 0;
  for (const name of files) {
    const data = await readFile(file(name));
    bytes += data.length;
    assets.push([name, 'sha256-' + digest(data)]);
  }
  const worker = await readFile(new URL('./offline-worker.js', import.meta.url), 'utf8');
  const revision = createHash('sha256').update(worker).update(JSON.stringify([version, assets])).digest('hex').slice(0, 16);
  await writeFile(file('offline-worker.js'), worker.replace('/* BUILD */ null', JSON.stringify({ revision, version, assets, bytes })));
}
