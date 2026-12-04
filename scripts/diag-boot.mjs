import { chromium } from 'playwright-core';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--enable-unsafe-webgpu', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (m) => console.log(`[console.${m.type()}]`, m.text().slice(0, 300)));
page.on('pageerror', (e) => console.log('[PAGEERROR]', String(e).slice(0, 600)));
page.on('requestfailed', (r) => console.log('[REQFAIL]', r.url().slice(0, 120), r.failure()?.errorText));
await page.goto('http://127.0.0.1:46028/#/sim', { waitUntil: 'load', timeout: 30000 }).catch((e) => console.log('goto:', String(e).slice(0, 200)));
for (let i = 0; i < 8; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const state = await page.evaluate(() => ({
    bootText: document.querySelector('#boot-text')?.textContent ?? null,
    bootMask: !!document.querySelector('.boot-mask'),
    appChildren: document.getElementById('app')?.children.length ?? -1,
    navItems: document.querySelectorAll('.nav-item').length,
    navTag: document.querySelector('.nav-item[data-route="records"] .nav-tag')?.textContent ?? null,
    pageHost: document.getElementById('page-host')?.children.length ?? -1,
    bodyLen: document.body.innerText.length,
  }));
  console.log(`t=${(i + 1) * 5}s`, JSON.stringify(state));
}
await page.screenshot({ path: 'scripts/shots/diag-boot.png' });
await browser.close();
process.exit(0);
