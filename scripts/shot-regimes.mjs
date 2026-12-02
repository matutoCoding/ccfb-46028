// 批量截取四种工况的 WebGPU 视图：node scripts/shot-regimes.mjs
import puppeteer from 'puppeteer-core';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-angle=d3d11', '--window-size=1600,1000'],
  defaultViewport: { width: 1600, height: 1000 },
});
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('[err]', m.text().slice(0, 200)); });
await page.goto('http://127.0.0.1:4173/#/simulate', { waitUntil: 'networkidle0', timeout: 60000 });
await new Promise((r) => setTimeout(r, 4000));

const regimes = ['blue', 'yellow', 'lift', 'flashback', 'wind'];

for (const name of regimes) {
  // 清掉持久化草稿后刷新，保证每组从默认 A100+NG 出发
  await page.evaluate(() => localStorage.removeItem('gflab.state.v2')).catch(() => {});
  await page.goto('http://127.0.0.1:4173/#/simulate', { waitUntil: 'networkidle0' });
  await new Promise((r) => setTimeout(r, 2500));
  await page.evaluate((kind) => {
    const s = window.__gflab.store;
    if (kind === 'yellow') s.draft.primaryAir = 0.32;
    if (kind === 'lift') {
      s.draft.primaryAir = 0.78;
      s.draft.burner.outer.holeCount = 108;
      s.draft.burner.outer.holeDiameterMm = 0.9;
    }
    if (kind === 'flashback') {
      s.draft.primaryAir = 0.5;
      s.draft.burner.outer.holeCount = 48;
      s.draft.burner.outer.holeDiameterMm = 2.4;
      s.draft.burner.inner.holeCount = 16;
      s.draft.burner.inner.holeDiameterMm = 2.4;
    }
    if (kind === 'wind') {
      s.draft.primaryAir = 0.62;
      s.draft.windSpeed = 3.6;
      s.draft.windDirDeg = 35;
    }
    s.commit();
  }, name);
  await new Promise((r) => setTimeout(r, 2800));
  const badge = await page.$eval('.vp-regime .regime-badge', (e) => e.textContent.trim()).catch(() => 'n/a');
  const chip = await page.$eval('.vp-hud-tr .hud-chip', (e) => e.textContent.trim()).catch(() => 'n/a');
  console.log(name, '=> badge:', badge, '|', chip);
  const el = await page.$('.viewport-wrap');
  await el.screenshot({ path: resolve(`scripts/shots/regime-${name}.png`) });
}

await browser.close();
console.log('done');
