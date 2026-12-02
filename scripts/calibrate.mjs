// 用 esbuild 打包标定入口后在 Node 运行（无需 ts-node）
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const outfile = resolve('scripts/.calib-out.mjs');
await build({
  entryPoints: ['scripts/calibrate-entry.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile,
  logLevel: 'warning',
});
await import(pathToFileURL(outfile).href);
