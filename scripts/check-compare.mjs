// 验证记录对比 -> 屏幕对比表/图表 + HTML 报告生成路径
import puppeteer from 'puppeteer-core';
import { resolve } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = process.env.SMOKE_PORT || '4173';
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--window-size=1600,1200'],
  defaultViewport: { width: 1600, height: 1200 },
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(`http://127.0.0.1:${PORT}/#/records`, { waitUntil: 'networkidle0', timeout: 60000 });
await page.waitForFunction(() => (document.getElementById('rec-chip-text')?.textContent || '').includes('15'), { timeout: 90000 });
await new Promise((r) => setTimeout(r, 1500));
await page.waitForSelector('.rec-card', { timeout: 30000 });

await page.$$eval('.rec-check', (els) => { els[0]?.click(); els[1]?.click(); });
await new Promise((r) => setTimeout(r, 500));
// 点击托盘里的“生成对比报告”
await page.$$eval('.compare-tray .btn-primary', (btns) => btns[0]?.click());
await new Promise((r) => setTimeout(r, 2500));

const info = await page.evaluate(() => ({
  tableRows: document.querySelectorAll('.compare-table tbody tr').length,
  charts: document.querySelectorAll('.compare-charts canvas').length,
  chartW: Array.from(document.querySelectorAll('.compare-charts canvas')).map((c) => c.width),
  compareVisible: !document.querySelector('#page-root .compare-section, .compare-table-wrap')?.closest('.hidden') ,
  sectionText: document.querySelector('.compare-table')?.textContent?.slice(0, 120),
}));
console.log('compare info:', JSON.stringify(info, null, 2));
await page.screenshot({ path: resolve('scripts/shots/compare-report.png') });
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
process.exit(errors.length ? 1 : 0);
