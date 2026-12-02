// WebGPU / WGSL 诊断：在系统 Chrome(headless) 中请求适配器、编译着色器、创建管线
import puppeteer from 'puppeteer-core';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const outfile = resolve('scripts/.wgsl-out.mjs');
await build({ entryPoints: ['src/render/wgsl.ts'], bundle: true, format: 'esm', outfile, logLevel: 'silent' });
const { FLAME_WGSL } = await import(pathToFileURL(outfile).href);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--enable-webgpu-developer-features', '--use-angle=d3d11'],
  defaultViewport: { width: 1280, height: 800 },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message));
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 1500));

const result = await page.evaluate(async (code) => {
  const r = { hasGpu: !!navigator.gpu };
  try {
    const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    r.adapter = ad
      ? {
          isFallback: ad.isFallbackAdapter,
          info: ad.info ? { vendor: ad.info.vendor, architecture: ad.info.architecture, device: ad.info.device, description: ad.info.description } : null,
        }
      : null;
    if (!ad) return r;
    const dev = await ad.requestDevice();
    r.device = true;
    const mod = dev.createShaderModule({ code });
    const info = await mod.getCompilationInfo();
    r.messages = info.messages.map((m) => ({ type: m.type, text: m.text, line: m.lineNum, pos: m.pos }));
    try {
      const bgl = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
      const layout = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });
      const fmt = navigator.gpu.getPreferredCanvasFormat();
      await dev.createRenderPipelineAsync({
        layout,
        vertex: { module: mod, entryPoint: 'vs' },
        fragment: { module: mod, entryPoint: 'fs', targets: [{ format: fmt }] },
        primitive: { topology: 'triangle-list' },
      });
      r.pipeline = 'OK';
    } catch (e) {
      r.pipelineError = String(e);
    }
  } catch (e) {
    r.error = String(e);
  }
  return r;
}, FLAME_WGSL);

console.log(JSON.stringify(result, null, 2));
console.log('---- page console ----');
console.log(logs.join('\n'));
await browser.close();
