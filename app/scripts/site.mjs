import { cp, mkdir, writeFile } from 'node:fs/promises';

await cp('../site', 'dist/guide', { recursive: true });
await mkdir('dist/app', { recursive: true });
await writeFile('dist/app/index.html', '<!doctype html><meta charset="utf-8"><title>VKB Unleashed</title><meta http-equiv="refresh" content="0;url=../"><a href="../">Open VKB Unleashed</a>');
