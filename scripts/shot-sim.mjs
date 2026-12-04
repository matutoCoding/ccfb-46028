// 聚焦截图：WebGPU 体渲染在 蓝焰 / 低λ黄焰 / 强风偏 三态下的画面
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dir = dirname(fileURLToPath(import.meta.url));
const shotDir = join(__dir, 'shots');
mkdirSync(shotDir, { recursive: true });
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const browser = await chromium.launch({
  executablePath: EDGE, headless: true,
  args: ['--enable-unsafe-webgpu', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });

await page.goto('http://127.0.0.1:46028/#/sim', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => {
  const tag = document.querySelector('.nav-item[data-route="records"] .nav-tag');
  return tag && tag.textContent === '10';
}, undefined, { timeout: 120000 });
await page.waitForTimeout(3500);

const tag = await page.textContent('.viewport .renderer-tag');
console.log('renderer:', tag.trim());

const setRange = async (index, value) => {
  await page.evaluate(({ index, value }) => {
    const inputs = document.querySelectorAll('.layout-sim > .card input[type=range]');
    const el = inputs[index];
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(value));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, { index, value });
  await page.waitForTimeout(900);
};

// 0 蓝焰基线
await page.locator('.viewport').screenshot({ path: join(shotDir, 'wgpu-0-blue.png') });
console.log('badge:', (await page.textContent('.vp-top-right .badge')).trim());

// 1 λ=0.50（R130+NG：富燃黄焰伴离焰）
await setRange(0, 0.5);
await page.locator('.viewport').screenshot({ path: join(shotDir, 'wgpu-1-yellow.png') });
console.log('badge λ0.5:', (await page.textContent('.vp-top-right .badge')).trim());

// 2 恢复 λ=.72 + 风速 6.5 + 风向 30
await setRange(0, 0.72);
await setRange(2, 6.5);
await setRange(3, 30);
await page.waitForTimeout(1200);
await page.locator('.viewport').screenshot({ path: join(shotDir, 'wgpu-2-wind.png') });
console.log('badge wind:', (await page.textContent('.vp-top-right .badge')).trim());

// 3 回火态：档位 0.22 + λ 0.92（当前 R130 标准孔未必回火，切到记录场景不做；仅看低档位小火）
await setRange(2, 0);
await setRange(1, 0.22);
await setRange(0, 0.92);
await page.waitForTimeout(900);
await page.locator('.viewport').screenshot({ path: join(shotDir, 'wgpu-3-low.png') });
console.log('badge low:', (await page.textContent('.vp-top-right .badge')).trim());

console.log('errors:', errors.length ? errors.slice(0, 5) : 'none');
await browser.close();
process.exit(0);
