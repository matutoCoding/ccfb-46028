// 照片对比页截图：等待种子数据 -> 切到照片模式 -> 截图
import puppeteer from 'puppeteer-core';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-angle=d3d11', '--window-size=1600,1000'],
  defaultViewport: { width: 1600, height: 1400 },
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto('http://127.0.0.1:4173/#/simulate', { waitUntil: 'networkidle0', timeout: 60000 });
await page.waitForFunction(() => (document.getElementById('rec-chip-text')?.textContent || '').includes('15'), { timeout: 90000 });
await new Promise((r) => setTimeout(r, 1500));
await page.$$eval('.seg-btn', (btns) => btns.find((b) => b.textContent.includes('照片'))?.click());
await new Promise((r) => setTimeout(r, 8000));
const info = await page.evaluate(() => ({
  sel: document.querySelector('.records-toolbar select')?.value,
  selText: document.querySelector('.records-toolbar select')?.selectedOptions[0]?.textContent,
  rows: document.querySelectorAll('.photo-metric-row').length,
  tags: Array.from(document.querySelectorAll('.photo-metric-row + div .tag, .card .tag')).map((e) => e.textContent.trim()).slice(0, 5),
}));
console.log(JSON.stringify(info, null, 2));
if (errs.length) console.log('PAGE ERRORS:', errs);
await page.screenshot({ path: resolve('scripts/shots/photo-final.png'), fullPage: false });
const stage = await page.$('.photo-stage');
if (stage) await stage.screenshot({ path: resolve('scripts/shots/photo-stage-final.png') });
await browser.close();
console.log('saved');
