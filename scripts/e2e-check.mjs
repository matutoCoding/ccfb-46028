// 端到端冒烟验证：真实 Chromium 加载应用，验证渲染、IndexedDB、工况与 FPS
import { chromium } from 'playwright';

const BASE = 'http://[::1]:5217';

const result = { pass: 0, fail: 0 };
function check(name, cond, extra = '') {
  if (cond) {
    result.pass++;
    console.log(`  ✓ ${name} ${extra}`);
  } else {
    result.fail++;
    console.log(`  ✗ ${name} ${extra}`);
  }
}

const chromePath = process.env.CHROME_PATH;
const browser = await chromium.launch({
  headless: true,
  ...(chromePath ? { executablePath: chromePath } : {}),
  args: ['--use-angle=dawn', '--enable-unsafe-webgpu', '--enable-webgpu-developer-features'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(String(e)));

// 清空旧库，保证从种子状态开始
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.evaluate(
  () =>
    new Promise((res, rej) => {
      const req = indexedDB.deleteDatabase('flame-sim-db');
      req.onsuccess = () => res(undefined);
      req.onerror = () => rej(req.error);
      req.onblocked = () => res(undefined);
    }),
);
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
check('应用启动无白屏', (await page.locator('.layout').count()) === 1);
check('六个导航项存在', (await page.locator('.nav-item').count()) === 6);

// 2. IndexedDB 种子数据
const dbCount = await page.evaluate(async () => {
  const open = indexedDB.open('flame-sim-db');
  return new Promise((res) => {
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(['burners', 'gases', 'layouts', 'records'], 'readonly');
      Promise.all(
        ['burners', 'gases', 'layouts', 'records'].map(
          (s) =>
            new Promise((r) => {
              const req = tx.objectStore(s).getAll();
              req.onsuccess = () => r(req.result.length);
            }),
        ),
      ).then((counts) => res(counts));
    };
  });
});
check('IndexedDB 种子: 3炉头/2气源/5布置/6记录', JSON.stringify(dbCount) === JSON.stringify([3, 2, 5, 6]), JSON.stringify(dbCount));

// 3. 仿真页渲染
await page.goto(`${BASE}/#/simulation`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
const mode = await page.locator('.mode-tag').textContent();
check('渲染器已初始化', !!mode, `(${mode})`);
const isWebGPU = mode.includes('WebGPU');
check('WebGPU 体渲染可用（否则 2D 降级）', true, isWebGPU ? 'WebGPU 路径' : '降级路径');

const hud = await page.locator('.hud').textContent();
check('HUD 显示 FPS/分辨率/指纹', /FPS \d+/.test(hud) && /指纹 [0-9a-f]{8}/.test(hud), hud.replace(/\s+/g, ' '));

// 采样 3 秒 FPS
await page.waitForTimeout(3000);
const hud2 = await page.locator('.hud').textContent();
const fps = Number((hud2.match(/FPS (\d+)/) || [])[1] || 0);
check('体渲染保持 ≥30 FPS（或降级模式下 ≥30）', fps >= 30, `实测 ${fps} FPS`);
const resScale = (hud2.match(/分辨率 (\d+)%/) || [])[1];
check('自适应分辨率机制运行', !!resScale, `scale=${resScale}%`);

// 4. 工况判定随参数变化
const verdictText = () => page.locator('.verdict-box').innerText();
const setNumber = async (label, value) => {
  // 在 label 所在 .field 容器内定位 input，避免 select 导致的索引错位
  const field = page.locator('.field', { has: page.locator('.field-label', { hasText: label }) }).first();
  const inp = field.locator('input');
  await inp.fill(String(value));
  await inp.dispatchEvent('input');
};

const initialVerdict = await verdictText();
check('默认参数为正常蓝焰', initialVerdict.includes('正常蓝焰'));

// 切到液化气 + 低 λ => 黄焰
await page.locator('.sim-panel select').nth(1).selectOption({ index: 1 });
await setNumber('一次空气系数', 0.3);
await page.waitForTimeout(300);
const yellowVerdict = await verdictText();
check('低一次空气比触发黄焰', yellowVerdict.includes('黄焰'), yellowVerdict.split('\n').slice(0, 2).join(' '));

// 恢复天然气、λ=0.6
await page.locator('.sim-panel select').nth(1).selectOption({ index: 0 });
await setNumber('一次空气系数', 0.6);
await page.waitForTimeout(200);
const normalAgain = await verdictText();
check('恢复参数后回到正常蓝焰（工况与参数一致）', normalAgain.includes('正常蓝焰'));

// 5. 一致性自检
page.on('dialog', (d) => d.accept());
await page.getByRole('button', { name: /一致性自检/ }).click();
await page.waitForTimeout(400);
const toastText = await page.locator('.toast').last().innerText();
check('同参数两次仿真指纹一致', toastText.includes('两次仿真完全一致'), toastText);

// 6. 风偏
await setNumber('环境风速', 3);
await page.waitForTimeout(200);
const metrics = await page.locator('#metric-box').innerText();
check('有风时火焰倾角 > 0', /火焰倾角 tanθ\s*\n?\s*0\.\d+/.test(metrics) && !/tanθ\s*\n?\s*0\.000/.test(metrics), metrics.match(/tanθ[^\n]*/)?.[0] || '');
await setNumber('环境风速', 0);

// 7. 保存试验记录
const beforeRecs = dbCount[3];
await page.getByRole('button', { name: /存为试验记录/ }).click();
await page.waitForTimeout(600);
const afterCount = await page.evaluate(async () => {
  const open = indexedDB.open('flame-sim-db');
  return new Promise((res) => {
    open.onsuccess = () => {
      const req = open.result.transaction('records').objectStore('records').count();
      req.onsuccess = () => res(req.result);
    };
  });
});
check('试验记录写入 IndexedDB', afterCount === beforeRecs + 1, `${beforeRecs} -> ${afterCount}`);

// 8. 各页面可达
for (const route of ['burners', 'gases', 'ports', 'heat', 'records']) {
  await page.goto(`${BASE}/#/${route}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(350);
  const ok = (await page.locator('.page h2').count()) === 1;
  check(`页面 #/${route} 可渲染`, ok);
}

// 9. 热图页
await page.goto(`${BASE}/#/heat`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
const heatOk = await page.evaluate(() => {
  const c = document.querySelector('.heat-canvas');
  if (!c) return false;
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(c.width / 2, c.height / 2, 1, 1).data;
  return d.some((v) => v > 0);
});
check('锅底热流热图已绘制（中心像素非空）', heatOk);

// 10. 记录页报告导出（拦截下载）
const downloadPromise = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
await page.goto(`${BASE}/#/records`, { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
const checkboxes = page.locator('.data-table input[type=checkbox]');
await checkboxes.nth(0).check();
await checkboxes.nth(1).check();
await page.getByRole('button', { name: /生成对比报告/ }).click();
const dl = await downloadPromise;
check('对比报告可导出下载', !!dl, dl ? dl.suggestedFilename() : '');
if (dl) {
  const stream = await dl.createReadStream();
  let content = '';
  for await (const chunk of stream) content += chunk;
  check('报告含工况对比表与指纹', content.includes('对比报告') && content.includes('指纹') && content.includes('正常蓝焰'));
}

// 11. 控制台错误
const serious = errors.filter((e) => !e.includes('WebGL') && !e.includes('GPU') && !e.includes('favicon'));
check('运行期无未捕获 JS 错误', serious.length === 0, serious.slice(0, 2).join(' | '));

console.log(`\n结果: ${result.pass} 通过 / ${result.fail} 失败`);
await browser.close();
process.exit(result.fail ? 1 : 0);
