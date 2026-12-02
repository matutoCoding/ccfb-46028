// 快速截取仿真视图（WebGPU）用于视觉调优：node scripts/shot-sim.mjs [route] [out]
import puppeteer from 'puppeteer-core';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const route = process.argv[2] || 'simulate';
const out = resolve(process.argv[3] || 'scripts/shots/wgpu-tune.png');
const waitMs = Number(process.argv[4] || 5000);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-angle=d3d11', '--window-size=1600,1000'],
  defaultViewport: { width: 1600, height: 1000 },
});
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text().slice(0, 300)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:4173/#/${route}`, { waitUntil: 'networkidle0', timeout: 60000 });
await new Promise((r) => setTimeout(r, waitMs));
const chip = await page.$eval('.vp-hud-tr .hud-chip', (e) => e.textContent.trim()).catch(() => 'n/a');
console.log('backend chip:', chip);
const el = await page.$('.viewport-wrap') || await page.$('.heat-wrap') || await page.$('.schematic-wrap');
if (el) await el.screenshot({ path: out });
else await page.screenshot({ path: out });
console.log('saved', out);
await browser.close();
