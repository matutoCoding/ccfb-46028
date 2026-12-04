// 浏览器冒烟测试（playwright-core 驱动系统 Edge）：
//  启动 → 等待 IndexedDB 播种 → 逐页检查渲染与交互 → 截图 → 收集控制台错误。
// 运行：node scripts/browser-smoke.mjs
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dir = dirname(fileURLToPath(import.meta.url));
const shotDir = join(__dir, 'shots');
mkdirSync(shotDir, { recursive: true });

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BASE = 'http://127.0.0.1:46028/';

const consoleErrors = [];
const pageErrors = [];

const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: [
    '--enable-unsafe-webgpu',
    '--no-sandbox',
  ],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
page.on('console', (msg) => {
  const t = msg.type();
  if (t === 'error' || t === 'warning') consoleErrors.push(`[${t}] ${msg.text()}`);
});
page.on('pageerror', (err) => pageErrors.push(String(err && err.stack ? err.stack : err)));

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`);
};

try {
  await page.goto(BASE + '#/sim', { waitUntil: 'domcontentloaded' });

  // 等待启动遮罩消失 + 记录数写入导航
  await page.waitForSelector('.boot-mask', { state: 'detached', timeout: 60000 }).catch(() => {});
  await page.waitForFunction(() => {
    const tag = document.querySelector('.nav-item[data-route="records"] .nav-tag');
    return tag && tag.textContent === '10';
  }, undefined, { timeout: 120000 });
  check('IndexedDB 播种完成（导航记录数=10）', true);

  // WebGPU 可用性与渲染器模式（等待异步初始化完成）
  const gpuAvailable = await page.evaluate(() => !!navigator.gpu);
  await page.waitForFunction(() => {
    const t = document.querySelector('.viewport .renderer-tag')?.textContent ?? '';
    return !t.includes('初始化');
  }, undefined, { timeout: 20000 }).catch(() => {});
  const rendererTag = await page.textContent('.viewport .renderer-tag');
  check('navigator.gpu 可用', gpuAvailable, `renderer tag: ${rendererTag.trim()}`);
  check('WebGPU/WGSL 渲染器生效（或明确降级）', /WebGPU|Canvas2D/.test(rendererTag), rendererTag.trim());

  await page.waitForTimeout(2500); // 让 rAF 跑若干帧 + 自适应
  const fpsText = await page.textContent('.fps-value');
  const condText = await page.textContent('.vp-top-right .badge');
  const canvasInfo = await page.evaluate(() => {
    const cs = Array.from(document.querySelectorAll('.viewport canvas')).map((c) => ({
      cls: c.className, w: c.width, h: c.height, clientW: c.clientWidth,
    }));
    return cs;
  });
  check('仿真视口画布存在且有后备尺寸', canvasInfo.length >= 2 && canvasInfo.every((c) => c.w > 100),
    JSON.stringify(canvasInfo));
  check('FPS HUD 有读数', /\d+/.test(fpsText || ''), `FPS=${fpsText}`);
  check('工况徽章显示', !!condText, condText?.trim());

  await page.screenshot({ path: join(shotDir, '01-sim.png') });

  // 复现校验按钮
  await page.locator('button', { hasText: '两次一致性校验' }).click({ timeout: 10000 });
  await page.waitForSelector('.report-conclusion', { timeout: 5000 });
  const reproOk = await page.evaluate(() => document.body.innerText.includes('复现通过：同一参数两次仿真结果完全一致'));
  check('UI 复现校验通过', reproOk);
  await page.screenshot({ path: join(shotDir, '02-sim-repro.png') });

  // 参数交互：把 λ 拖到 0.45（用原生 input 事件）
  await page.evaluate(() => {
    const inputs = document.querySelectorAll('.layout-sim > .card input[type=range]');
    const lambda = inputs[0];
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(lambda, '0.45');
    lambda.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(600);
  const condAfter = await page.textContent('.vp-top-right .badge');
  check('参数变化后工况徽章更新（λ0.45 应出现黄/离焰）', /黄|离焰|回火/.test(condAfter || ''), condAfter?.trim());
  await page.screenshot({ path: join(shotDir, '03-sim-lambda045.png') });

  // 恢复 λ=0.72
  await page.evaluate(() => {
    const inputs = document.querySelectorAll('.layout-sim > .card input[type=range]');
    const lambda = inputs[0];
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(lambda, '0.72');
    lambda.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(500);

  // ---- 炉头页 ----
  await page.goto(BASE + '#/burners', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const burnerCards = await page.locator('.catalog-card').count();
  const thumbDrawn = await page.evaluate(() => {
    const c = document.querySelector('.catalog-thumb canvas');
    return c ? c.width > 100 : false;
  });
  check('炉头页目录卡片=3', burnerCards === 3, `count=${burnerCards}`);
  check('炉头俯视缩略图已绘制', thumbDrawn);
  await page.screenshot({ path: join(shotDir, '04-burners.png'), fullPage: true });

  // ---- 气源页 ----
  await page.goto(BASE + '#/gas', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const gasCards = await page.locator('.catalog-card').count();
  const wobbe = await page.evaluate(() => document.body.innerText.includes('华白数'));
  check('气源页卡片=2 且显示华白数', gasCards === 2 && wobbe, `count=${gasCards}`);
  await page.screenshot({ path: join(shotDir, '05-gas.png'), fullPage: true });

  // ---- 火孔布置页 ----
  await page.goto(BASE + '#/ports', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const portSliders = await page.locator('.slider-row').count();
  const portCanvas = await page.evaluate(() => {
    const c = document.querySelector('.canvas-box canvas');
    return c ? c.width > 100 : false;
  });
  // 圆孔默认 4 个滑块（数量/孔距/孔径/倾角），槽孔时额外出现槽长滑块
  check('火孔页滑块≥4 且俯视图绘制', portSliders >= 4 && portCanvas, `sliders=${portSliders}`);
  // 拖动孔数滑块到 90，检查派生孔距变化
  const pitchBefore = await page.evaluate(() => document.querySelector('.stat-value')?.textContent);
  await page.evaluate(() => {
    const inputs = document.querySelectorAll('.slider-row input[type=range]');
    const count = inputs[0];
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(count, '90');
    count.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(400);
  const pitchAfter = await page.evaluate(() => document.querySelector('.stat-value')?.textContent);
  check('孔数↔孔距联动', pitchBefore !== pitchAfter, `${pitchBefore} -> ${pitchAfter}`);
  await page.screenshot({ path: join(shotDir, '06-ports.png') });

  // ---- 锅底受热页 ----
  await page.goto(BASE + '#/heat', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const heatCanvasOk = await page.evaluate(() => {
    const cs = document.querySelectorAll('canvas');
    return Array.from(cs).some((c) => c.width > 300);
  });
  const effText = await page.evaluate(() => document.body.innerText.match(/估计热效率[\s\S]{0,40}?([\d.]+%)/)?.[1] ?? '');
  check('受热页热图/曲线画布已绘制', heatCanvasOk);
  check('热效率数值显示', /%/.test(effText), effText);
  await page.screenshot({ path: join(shotDir, '07-heat.png') });

  // ---- 记录页 ----
  await page.goto(BASE + '#/records', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000); // 照片 ObjectURL + 叠加绘制
  const recordItems = await page.locator('.record-item').count();
  const photoLoaded = await page.evaluate(async () => {
    const img = document.querySelector('.overlay-stage img.photo-layer');
    if (!img) return { hasImg: false };
    if (!img.complete) await new Promise((res) => { img.onload = res; img.onerror = res; setTimeout(res, 4000); });
    return { hasImg: true, natural: img.naturalWidth, src: img.src.slice(0, 24) };
  });
  const reportRows = await page.locator('.report-table tbody tr').count();
  const conclusion = await page.evaluate(() => document.body.innerText.includes('一致性分析结论'));
  check('记录列表=10 条', recordItems === 10, `count=${recordItems}`);
  check('种子合成照片已加载到叠加层', photoLoaded.hasImg && photoLoaded.natural > 0, JSON.stringify(photoLoaded));
  check('对比报告表已生成（默认4组）', reportRows >= 15 && conclusion, `rows=${reportRows}`);
  await page.screenshot({ path: join(shotDir, '08-records.png'), fullPage: false });

  // 切换到黄焰记录 sc-03 详情
  await page.evaluate(() => {
    const items = document.querySelectorAll('.record-item');
    for (const it of items) if (it.textContent.includes('λ0.50')) { it.click(); break; }
  });
  await page.waitForTimeout(1200);
  const yellowDetail = await page.evaluate(() => document.querySelector('.vp-top-right, .badge-lg')?.textContent ?? document.body.innerText.includes('黄焰'));
  check('切换黄焰记录详情', /黄焰/.test(yellowDetail || ''));
  await page.screenshot({ path: join(shotDir, '09-record-yellow.png') });

  // 导出报告按钮不报错（触发下载在 headless 下会被接受）
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }).catch(() => null),
    page.click('text=导出 Markdown 报告'),
  ]);
  check('Markdown 报告可导出下载', !!download, download ? download.suggestedFilename() : 'no download');

} catch (err) {
  console.error('SMOKE FATAL', err);
  pageErrors.push(String(err));
  await page.screenshot({ path: join(shotDir, 'error.png') }).catch(() => {});
} finally {
  await browser.close();
}

console.log('\n=== 控制台错误/警告（前 20 条）===');
for (const m of consoleErrors.slice(0, 20)) console.log(m);
console.log(`\n页面未捕获异常: ${pageErrors.length}`);
for (const e of pageErrors.slice(0, 10)) console.log('PAGEERROR:', e.slice(0, 500));

const failed = results.filter((r) => !r.ok);
console.log(`\n=== 冒烟结果: ${results.length - failed.length}/${results.length} 通过 ===`);
process.exit(failed.length || pageErrors.length ? 1 : 0);
