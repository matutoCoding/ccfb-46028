// 浏览器冒烟测试：puppeteer-core + 系统 Chrome，逐页加载、收集错误、截图、验证 WebGPU 与种子数据
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn as spawnProc } from 'node:child_process';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = process.env.SMOKE_PORT || '4188';
const BASE = `http://127.0.0.1:${PORT}/`;
const SHOT_DIR = resolve('scripts/shots');
mkdirSync(SHOT_DIR, { recursive: true });

// 自带预览服务器（若已在 4173 运行可用 SMOKE_SERVER=external SMOKE_PORT=4173）
let serverProc = null;
if (process.env.SMOKE_SERVER !== 'external') {
  serverProc = spawnProc('cmd.exe', ['/c', 'npx', 'vite', 'preview', '--port', PORT, '--strictPort', '--host', '127.0.0.1'], {
    windowsHide: true,
    stdio: 'ignore',
  });
  const killServer = () => {
    try { spawnProc('taskkill', ['/pid', String(serverProc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* noop */ }
  };
  process.on('exit', killServer);
}
async function waitForServer(url, timeoutMs = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error('preview server not ready: ' + url);
}
if (serverProc) await waitForServer(BASE);

const errors = [];
const consoleMsgs = [];

process.on('unhandledRejection', (e) => {
  errors.push('UNHANDLED: ' + (e?.stack || String(e)));
  try {
    writeFileSync(resolve('scripts/smoke-console.log'), consoleMsgs.join('\n'), 'utf8');
    writeFileSync(resolve('scripts/smoke-errors.log'), errors.join('\n\n'), 'utf8');
  } catch { /* noop */ }
  console.error('SMOKE FATAL:', e);
  process.exit(1);
});

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--enable-unsafe-webgpu',
    '--enable-webgpu-developer-features',
    '--use-angle=d3d11',
    '--window-size=1600,1000',
  ],
  defaultViewport: { width: 1600, height: 1000 },
});

const page = await browser.newPage();
page.on('console', (msg) => {
  const t = msg.type();
  const text = msg.text();
  consoleMsgs.push(`[${t}] ${text}`);
  if (t === 'error') errors.push(text);
});
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '')));

async function shot(name) {
  await new Promise((r) => setTimeout(r, 600));
  await page.screenshot({ path: resolve(SHOT_DIR, name + '.png') });
  console.log('shot:', name);
}

async function waitFor(sel, timeout = 60000) {
  await page.waitForSelector(sel, { timeout });
}

// 1. 首屏（默认 simulate）
console.log('== load simulate ==');
await page.goto(BASE + '#/simulate', { waitUntil: 'networkidle0', timeout: 60000 });
await new Promise((r) => setTimeout(r, 3000));

const gpu = await page.evaluate(() => ({
  hasGpu: !!navigator.gpu,
  chips: Array.from(document.querySelectorAll('.hud-chip')).map((e) => e.textContent.trim()),
  canvas: (() => { const c = document.querySelector('.viewport-wrap canvas'); return c ? { w: c.width, h: c.height, cls: c.className } : null; })(),
  recChip: document.getElementById('rec-chip-text')?.textContent,
  regime: document.querySelector('.vp-regime .regime-badge')?.textContent?.trim(),
}));
console.log('GPU probe:', JSON.stringify(gpu, null, 2));
await shot('01-simulate-volume');

// 等待种子数据（15 组）
console.log('== wait seed records ==');
try {
  await page.waitForFunction(() => (document.getElementById('rec-chip-text')?.textContent || '').includes('15'), { timeout: 90000 });
  console.log('seed ready:', await page.$eval('#rec-chip-text', (e) => e.textContent));
} catch (e) {
  console.log('seed wait timeout; rec chip =', await page.$eval('#rec-chip-text', (e) => e.textContent).catch(() => 'n/a'));
}
await new Promise((r) => setTimeout(r, 2000));
await shot('02-simulate-after-seed');

// 2. 照片对比模式
console.log('== photo overlay mode ==');
const photoBtn = await page.$$eval('.seg-btn', (btns) => {
  const b = btns.find((x) => x.textContent.includes('照片'));
  if (b) { b.click(); return true; }
  return false;
});
console.log('photo btn clicked:', photoBtn);
await new Promise((r) => setTimeout(r, 6000));
const photoInfo = await page.evaluate(() => {
  const c = document.querySelector('.photo-canvas');
  const metrics = document.querySelector('#photo-metrics-host, .card .kv-list') ;
  return {
    photoCanvas: c ? { w: c.width, h: c.height } : null,
    metricText: document.querySelectorAll('.photo-metric-row').length,
    tags: Array.from(document.querySelectorAll('.photo-panel .tag, .card .tag')).slice(0, 6).map((e) => e.textContent.trim()),
  };
});
console.log('photo info:', JSON.stringify(photoInfo));
await shot('03-photo-overlay');

// 3. 其他页面
for (const [route, name] of [['burner', '04-burner'], ['gas', '05-gas'], ['holes', '06-holes'], ['heating', '07-heating'], ['records', '08-records']]) {
  console.log('== route', route, '==');
  await page.goto(BASE + '#' + route, { waitUntil: 'networkidle0', timeout: 60000 });
  await new Promise((r) => setTimeout(r, 2200));
  if (route === 'records') {
    try {
      await waitFor('.rec-card', 30000);
      const count = await page.$$eval('.rec-card', (els) => els.length);
      console.log('rec cards:', count);
      // 打开第一个详情
      await page.$$eval('.rec-actions .btn', (btns) => { const b = btns.find((x) => x.textContent.includes('详情')); b?.click(); });
      await new Promise((r) => setTimeout(r, 1800));
      await shot('09-record-detail');
      await page.keyboard.press('Escape');
      await new Promise((r) => setTimeout(r, 600));
      // 在页面内依次点击前两个对比勾选（每次点击会重渲染列表，不能持有旧句柄）
      await page.$$eval('.rec-check', (els) => { els[0]?.click(); els[1]?.click(); });
      await new Promise((r) => setTimeout(r, 600));
      const trayText = await page.$eval('.compare-tray', (e) => e.textContent).catch(() => 'no-tray');
      console.log('compare tray:', trayText.slice(0, 80));
      await shot('10-records-compare-tray');
    } catch (e) {
      console.log('records route interaction failed:', e.message);
      errors.push('records interaction: ' + e.message);
      await shot('10-records-error').catch(() => {});
    }
  }
  if (route === 'heating') {
    const heat = await page.evaluate(() => {
      const c = document.querySelector('.heat-canvas');
      return c ? { w: c.width, h: c.height } : null;
    });
    console.log('heat canvas:', JSON.stringify(heat));
  }
  if (route === 'holes') {
    const sch = await page.evaluate(() => { const c = document.querySelector('.schematic-canvas'); return c ? { w: c.width, h: c.height } : null; });
    console.log('schematic:', JSON.stringify(sch));
  }
  await shot(name);
}

// 4. 交互：在仿真页拖动 α 滑块到黄焰区，验证工况联动
console.log('== interaction: alpha -> yellow ==');
await page.goto(BASE + '#/simulate', { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 2500));
await page.evaluate(() => {
  const inputs = Array.from(document.querySelectorAll('input[type=range]'));
  const alpha = inputs[0];
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(alpha, '0.32');
  alpha.dispatchEvent(new Event('input', { bubbles: true }));
  alpha.dispatchEvent(new Event('change', { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 1200));
const regimeAfter = await page.$eval('.vp-regime .regime-badge', (e) => e.textContent.trim()).catch(() => 'n/a');
console.log('regime after alpha=0.32:', regimeAfter);
await shot('11-sim-yellow-interaction');

// 输出控制台错误汇总
console.log('\n===== CONSOLE ERRORS (' + errors.length + ') =====');
for (const e of errors.slice(0, 40)) console.log(e.slice(0, 600));
writeFileSync(resolve('scripts/smoke-console.log'), consoleMsgs.join('\n'), 'utf8');
writeFileSync(resolve('scripts/smoke-errors.log'), errors.join('\n\n'), 'utf8');

await browser.close();
const realErrors = errors.filter((e) => !/favicon|GPU stall|WebGPU.*fallback/i.test(e));
if (realErrors.length) {
  console.log('SMOKE RESULT: FAIL (' + realErrors.length + ' errors)');
  process.exit(1);
}
console.log('SMOKE RESULT: OK');
