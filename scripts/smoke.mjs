// 零依赖 CDP 冒烟测试：启动系统 Chrome 无头模式，加载预览服务器，
// 收集控制台异常，遍历 7 个路由，点击工况场景，校验 IndexedDB 种子与画布。
// 运行：node scripts/smoke.mjs
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.SMOKE_PORT ?? 9366);
const BASE = 'http://127.0.0.1:4173';
const SHOT_DIR = join(process.cwd(), 'scripts', '.smoke');
mkdirSync(SHOT_DIR, { recursive: true });
const userDir = join(process.env.TEMP ?? '/tmp', `gflab-chrome-${Date.now()}`);
mkdirSync(userDir, { recursive: true });

const issues = [];
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${userDir}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--window-size=1600,1000',
  '--enable-unsafe-webgpu',
  // 注意：不要在本机无头环境加 --use-angle=swiftshader，否则 Dawn 适配器可能返回 null；
  // 默认标志下 Chrome 158 + NVIDIA 可正常拿到 WebGPU（见 scripts/wgpu-check.mjs 验证）。
  ...(process.env.SMOKE_SWIFT ? ['--enable-features=Vulkan', '--use-angle=swiftshader'] : []),
  '--disable-background-networking',
  'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });
chrome.stderr.on('data', () => {});

async function getJSON(path) {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`);
  return r.json();
}
for (let i = 0; i < 50; i++) {
  try { await getJSON('/json/version'); break; } catch { await sleep(200); }
}
const list = await getJSON('/json/list');
const pageTarget = list.find((t) => t.type === 'page');
if (!pageTarget) { console.error('no page target'); process.exit(1); }
const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject); });

let msgId = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
  } else if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails;
    issues.push('EXCEPTION: ' + (d.exception?.description ?? d.text));
  } else if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
    const text = m.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
    if (text && !text.includes('favicon')) issues.push(`CONSOLE ${m.params.type}: ${text.slice(0, 300)}`);
  } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
    issues.push('LOG: ' + m.params.entry.text);
  }
});
function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
}
async function evaljs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('EVAL: ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
  return r.result.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOT_DIR, name), Buffer.from(r.data, 'base64'));
  console.log('  screenshot ->', name);
}

await send('Runtime.enable');
await send('Page.enable');
await send('Log.enable');

const results = {};
try {
  console.log('▶ 导航到 #/sim，等待种子生成与渲染…');
  await send('Page.navigate', { url: `${BASE}/#/sim` });
  // 等待启动遮罩（种子入库 + 19 张照片生成）消失，最多 90s
  let booted = false;
  for (let i = 0; i < 90; i++) {
    await sleep(1000);
    booted = await evaljs(`!document.querySelector('.boot-overlay')`).catch(() => false);
    if (booted) { console.log(`  启动遮罩在 ${i + 1}s 后消失`); break; }
  }
  await sleep(2500); // 让 WebGPU 自适应/帧率稳定

  results.boot = await evaljs(`({
    nav: document.querySelectorAll('.nav-item').length,
    bootOverlay: !!document.querySelector('.boot-overlay'),
    fps: document.querySelector('.fps-text')?.textContent ?? null,
    backend: document.querySelector('.backend-text')?.textContent ?? null,
    gpu: !!navigator.gpu,
    canvases: document.querySelectorAll('canvas').length,
    hudRegime: document.querySelector('.hud-regime')?.textContent?.replace(/\\s+/g,' ').trim().slice(0,80) ?? null,
    scenarioBtns: document.querySelectorAll('.scenario-bar .btn').length,
    checkItems: document.querySelectorAll('.check-item').length,
    statTiles: document.querySelectorAll('.stat-tile').length,
  })`);
  console.log('sim 状态:', JSON.stringify(results.boot, null, 2));

  results.idb = await evaljs(`new Promise((resolve) => {
    const req = indexedDB.open('gas-flame-lab');
    req.onsuccess = () => {
      const db = req.result;
      const out = {};
      for (const store of ['experiments','photos']) {
        const q = db.transaction(store).objectStore(store).count();
        q.onsuccess = () => { out[store] = q.result; if (Object.keys(out).length === 2) resolve(out); };
        q.onerror = () => resolve({ error: String(q.error) });
      }
    };
    req.onerror = () => resolve({ error: 'open failed' });
  })`);
  console.log('IndexedDB:', JSON.stringify(results.idb));

  await shot('01-sim-blue.png');

  // 场景交互：黄焰 → 回火 → 蓝焰
  for (const [name, expectText] of [['黄焰', '黄焰'], ['回火', '回火'], ['标准蓝焰', '蓝焰']]) {
    await evaljs(`[...document.querySelectorAll('.scenario-bar .btn')].find(b => b.textContent.includes(${JSON.stringify(name)}))?.click()`);
    await sleep(900);
    const hud = await evaljs(`document.querySelector('.hud-regime-text')?.textContent ?? null`);
    const badge = await evaljs(`document.querySelector('.verdict-line .badge')?.textContent ?? null`);
    console.log(`场景「${name}」-> HUD=${hud} 徽章=${badge}`);
    issues.push(...(hud && hud.includes(expectText) ? [] : [`场景一致性: 点击${name}后 HUD 显示 ${hud}（期望含 ${expectText}）`]));
    if (name === '回火') await shot('02-sim-flashback.png');
    if (name === '黄焰') await shot('03-sim-yellow.png');
  }
  // 复现校验按钮
  await evaljs(`[...document.querySelectorAll('.repro-host .btn')].find(b=>b.textContent.includes('复现校验'))?.click()`);
  await sleep(1200);
  results.repro = await evaljs(`document.querySelector('.repro-result .repro-title')?.textContent ?? null`);
  console.log('复现校验:', results.repro);

  // 风偏场景：验证 WebGPU 风偏 / FPS / 后端
  await evaljs(`[...document.querySelectorAll('.scenario-bar .btn')].find(b => b.textContent.includes('侧风'))?.click()`);
  await sleep(1600);
  results.wind = await evaljs(`({ hud: document.querySelector('.hud-regime-text')?.textContent ?? null, wind: document.querySelector('.wind-compass')?.textContent?.replace(/\\s+/g,' ').trim() ?? null, fps: document.querySelector('.fps-text')?.textContent ?? null, backend: document.querySelector('.backend-text')?.textContent ?? null })`);
  console.log('风偏场景:', JSON.stringify(results.wind));
  await shot('07-sim-wind.png');
  await evaljs(`[...document.querySelectorAll('.scenario-bar .btn')].find(b => b.textContent.includes('标准蓝焰'))?.click()`);
  await sleep(1400);
  await shot('08-sim-blue-webgpu.png');

  if (!String(results.boot.backend ?? '').includes('WGSL')) {
    issues.push('WebGPU/WGSL 后端未在应用中启用：' + results.boot.backend);
  }
  if (results.idb?.experiments !== 19 || results.idb?.photos !== 19) {
    issues.push(`种子数据数量异常: ${JSON.stringify(results.idb)}（期望 experiments=19 photos=19）`);
  }

  // 路由遍历
  for (const route of ['burner', 'gas', 'ports', 'heat', 'compare', 'records']) {
    await evaljs(`location.hash = '#/${route}'`);
    await sleep(2200);
    const info = await evaljs(`(() => {
      const q = (s) => document.querySelectorAll(s).length;
      const out = { route: location.hash, title: document.querySelector('.page-title')?.textContent ?? null };
      if ('${route}' === 'burner') Object.assign(out, { burnerCards: q('.burner-card'), topSvg: q('.top-view-svg'), kv: q('.kv-row') });
      if ('${route}' === 'gas') Object.assign(out, { gasCards: q('.gas-card'), sliders: q('.gas-card .slider') });
      if ('${route}' === 'ports') Object.assign(out, { ringTabs: q('.ring-tab'), sliders: q('.slider-row'), tiltSvg: q('.tilt-svg') });
      if ('${route}' === 'heat') {
        const c = document.querySelector('.heat-canvas');
        let bright = 0, alphaOk = 0;
        if (c) { const d = c.getContext('2d').getImageData(0,0,c.width,c.height).data; for (let i=0;i<d.length;i+=16) { if (d[i+3] > 200) alphaOk++; if (d[i]+d[i+1]+d[i+2] > 150) bright++; } }
        Object.assign(out, { heatCanvas: !!c, brightSamples: bright, opaqueSamples: alphaOk, eff: document.querySelector('.stat-value')?.textContent ?? null, profile: q('.profile-canvas') });
      }
      if ('${route}' === 'compare') Object.assign(out, { photos: q('.photo-item'), score: document.querySelector('.score-big')?.textContent ?? null, compareCanvas: q('.compare-canvas'), modeBtns: q('.mode-seg .seg-btn') });
      if ('${route}' === 'records') Object.assign(out, { rows: q('.records-table tbody tr'), reportRows: q('.report-table tbody tr'), charts: q('.bar-canvas'), filterBtns: q('.filter-bar .select') });
      return out;
    })()`);
    console.log(`路由 ${route}:`, JSON.stringify(info));
    results[route] = info;
    if (route === 'heat') await shot('04-heat.png');
    if (route === 'compare') await sleep(2500), await shot('05-compare.png');
    if (route === 'records') await shot('06-records.png');
  }

  // 记录页勾选/报告已默认 4 条；测试载入参数跳转
  console.log('▶ 冒烟完成');
} catch (e) {
  issues.push('SMOKE FATAL: ' + e.stack);
  console.error(e);
  await shot('99-error.png').catch(() => {});
} finally {
  await sleep(500);
  ws.close();
  try { chrome.kill(); } catch { /* noop */ }
  // Windows 下 chrome.exe 启动器会派生进程树，用 taskkill /T 清理
  try { spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* noop */ }
}

console.log('\n================ 问题汇总 ================');
if (issues.length) {
  for (const i of issues) console.log('• ' + i);
  console.log(`\n共 ${issues.length} 条`);
  process.exit(1);
} else {
  console.log('✅ 无控制台异常，所有检查通过');
}
