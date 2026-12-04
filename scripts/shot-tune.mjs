// 调参截图（持久化浏览器配置，IDB 播种只发生一次）：
// 蓝焰 / λ0.5 伴黄 / λ0.38 强黄 / 风偏 / 低档位回火
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dir = dirname(fileURLToPath(import.meta.url));
const shotDir = join(__dir, 'shots');
mkdirSync(shotDir, { recursive: true });
const profileDir = join(__dir, '.pw-profile');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const context = await chromium.launchPersistentContext(profileDir, {
  executablePath: EDGE,
  headless: true,
  viewport: { width: 1440, height: 900 },
  args: ['--enable-unsafe-webgpu', '--no-sandbox'],
});
const page = context.pages()[0] ?? await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });

await page.goto('http://127.0.0.1:46028/#/sim', { waitUntil: 'domcontentloaded' });
// 首次运行需要播种；持久配置之后直接就绪
await page.waitForFunction(() => {
  const tag = document.querySelector('.nav-item[data-route="records"] .nav-tag');
  return tag && tag.textContent === '10';
}, undefined, { timeout: 120000 });
await page.waitForTimeout(3000);
console.log('renderer:', (await page.textContent('.viewport .renderer-tag')).trim());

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
const shot = (name) => page.locator('.viewport').screenshot({ path: join(shotDir, name) });

// 持久配置会保留上次会话，先把全部工况滑块重置为默认蓝焰基线
await setRange(0, 0.72); // λ1
await setRange(1, 1.0);  // 档位
await setRange(2, 0);    // 风速
await setRange(3, 0);    // 风向
await setRange(4, 25);   // 温度
await page.waitForTimeout(1200);

await shot('tune-0-blue.png');
console.log('blue:', (await page.textContent('.vp-top-right .badge')).trim());

await setRange(0, 0.5);
await shot('tune-1-yellow-mid.png');
console.log('λ0.5:', (await page.textContent('.vp-top-right .badge')).trim());

await setRange(0, 0.38);
await shot('tune-2-yellow-strong.png');
console.log('λ0.38:', (await page.textContent('.vp-top-right .badge')).trim());

await setRange(0, 0.72);
await setRange(2, 6.5);
await setRange(3, 30);
await page.waitForTimeout(1200);
await shot('tune-3-wind.png');
console.log('wind:', (await page.textContent('.vp-top-right .badge')).trim());

await setRange(2, 0);
await setRange(1, 0.22);
await setRange(0, 0.92);
await page.waitForTimeout(1000);
await shot('tune-4-flash.png');
console.log('low:', (await page.textContent('.vp-top-right .badge')).trim());

console.log('errors:', errors.length ? errors.slice(0, 6) : 'none');
await context.close();
process.exit(0);
